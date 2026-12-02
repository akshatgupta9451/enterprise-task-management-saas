"""Task API: CRUD, PATCH semantics, status/assignee endpoints, filtering, subtasks."""

from datetime import date, timedelta

import httpx
import pytest

from app.models import OrgRole, WorkspaceRole

from .conftest import Org, RegisterFn, add_org_member, add_workspace_member, create_project, create_task


@pytest.fixture
async def project(client: httpx.AsyncClient, org: Org) -> dict:
    return await create_project(client, org)


def tasks_path(org: Org, project: dict, query: str = "") -> str:
    return org.path(f"/projects/{project['id']}/tasks{query}")


# ── Create / read ─────────────────────────────────────────────────────────────


async def test_create_task_defaults_and_numbering(client: httpx.AsyncClient, org: Org, project: dict):
    first = await create_task(client, org, project["id"], title="  Write the spec  ")
    second = await create_task(client, org, project["id"], title="Review it")
    assert first["title"] == "Write the spec"  # trimmed
    assert (first["number"], second["number"]) == (1, 2)  # per-project sequence (WEB-1, WEB-2)
    assert (first["status"], first["priority"], first["reporter_id"], first["completed_at"]) == ("todo", "none", org.owner.id, None)

    other = await create_project(client, org, key="OPS")
    assert (await create_task(client, org, other["id"]))["number"] == 1  # numbering restarts per project


@pytest.mark.parametrize(
    "payload",
    [{"title": ""}, {"title": "   "}, {"title": "x" * 501}, {"title": "ok", "priority": "critical"}, {"title": "ok", "status": "blocked"}, {"title": "ok", "due_date": "next friday"}],
)
async def test_create_task_validation(client: httpx.AsyncClient, org: Org, project: dict, payload: dict):
    assert (await client.post(tasks_path(org, project), json=payload, headers=org.owner.headers)).status_code == 422


async def test_creating_done_task_sets_completed_at(client: httpx.AsyncClient, org: Org, project: dict):
    task = await create_task(client, org, project["id"], status="done")
    assert task["completed_at"] is not None


async def test_get_task_and_404s(client: httpx.AsyncClient, org: Org, project: dict):
    task = await create_task(client, org, project["id"])
    assert (await client.get(org.path(f"/tasks/{task['id']}"), headers=org.owner.headers)).json()["id"] == task["id"]
    assert (await client.get(org.path("/tasks/00000000-0000-0000-0000-000000000000"), headers=org.owner.headers)).status_code == 404


# ── PATCH semantics ───────────────────────────────────────────────────────────


async def test_patch_omitted_fields_unchanged_null_clears(client: httpx.AsyncClient, org: Org, project: dict):
    task = await create_task(client, org, project["id"], description="Details", due_date="2030-01-01", priority="high")
    r = await client.patch(org.path(f"/tasks/{task['id']}"), json={"title": "Renamed"}, headers=org.owner.headers)
    body = r.json()
    assert (body["title"], body["description"], body["due_date"], body["priority"]) == ("Renamed", "Details", "2030-01-01", "high")

    body = (await client.patch(org.path(f"/tasks/{task['id']}"), json={"description": None, "due_date": None}, headers=org.owner.headers)).json()
    assert (body["description"], body["due_date"]) == (None, None)


@pytest.mark.parametrize("field", ["title", "status", "priority", "position"])
async def test_patch_rejects_null_for_required_fields(client: httpx.AsyncClient, org: Org, project: dict, field: str):
    task = await create_task(client, org, project["id"])
    r = await client.patch(org.path(f"/tasks/{task['id']}"), json={field: None}, headers=org.owner.headers)
    assert r.status_code == 422


async def test_completed_at_follows_status(client: httpx.AsyncClient, org: Org, project: dict):
    task = await create_task(client, org, project["id"])
    done = (await client.put(org.path(f"/tasks/{task['id']}/status"), json={"status": "done"}, headers=org.owner.headers)).json()
    assert done["status"] == "done" and done["completed_at"] is not None
    # Setting done again keeps the original completion time.
    again = (await client.patch(org.path(f"/tasks/{task['id']}"), json={"status": "done"}, headers=org.owner.headers)).json()
    assert again["completed_at"] == done["completed_at"]
    reopened = (await client.put(org.path(f"/tasks/{task['id']}/status"), json={"status": "in_review"}, headers=org.owner.headers)).json()
    assert reopened["completed_at"] is None


async def test_position_update_for_manual_ordering(client: httpx.AsyncClient, org: Org, project: dict):
    a = await create_task(client, org, project["id"], title="A")
    b = await create_task(client, org, project["id"], title="B")
    # Move B above A (positions are floats; midpoint-style values are fine).
    await client.patch(org.path(f"/tasks/{b['id']}"), json={"position": a["position"] - 0.5}, headers=org.owner.headers)
    titles = [t["title"] for t in (await client.get(tasks_path(org, project), headers=org.owner.headers)).json()["items"]]
    assert titles == ["B", "A"]


# ── Assignment ────────────────────────────────────────────────────────────────


async def test_assign_and_unassign(client: httpx.AsyncClient, org: Org, project: dict, register: RegisterFn):
    teammate = await register("Teammate")
    await add_org_member(org.org_id, teammate.id, OrgRole.MEMBER)
    await add_workspace_member(org.org_id, org.workspace_id, teammate.id, WorkspaceRole.MEMBER)
    task = await create_task(client, org, project["id"])

    r = await client.put(org.path(f"/tasks/{task['id']}/assignee"), json={"assignee_id": teammate.id}, headers=org.owner.headers)
    assert r.status_code == 200 and r.json()["assignee_id"] == teammate.id
    r = await client.put(org.path(f"/tasks/{task['id']}/assignee"), json={"assignee_id": None}, headers=org.owner.headers)
    assert r.json()["assignee_id"] is None
    # The field is required: an empty body must not silently unassign.
    assert (await client.put(org.path(f"/tasks/{task['id']}/assignee"), json={}, headers=org.owner.headers)).status_code == 422


async def test_assignee_must_be_able_to_see_the_project(client: httpx.AsyncClient, org: Org, project: dict, register: RegisterFn):
    task = await create_task(client, org, project["id"])
    outsider = await register("Outsider", org="Elsewhere")
    no_workspace = await register("NoWorkspace")
    await add_org_member(org.org_id, no_workspace.id, OrgRole.MEMBER)  # in the org, but not in the project's workspace
    for user in (outsider, no_workspace):
        r = await client.put(org.path(f"/tasks/{task['id']}/assignee"), json={"assignee_id": user.id}, headers=org.owner.headers)
        assert r.status_code == 400, user.name


# ── Listing: filters, search, sort, pagination ────────────────────────────────


async def test_filters_search_and_sort(client: httpx.AsyncClient, org: Org, project: dict):
    today = date.today()
    await create_task(client, org, project["id"], title="Overdue bug", priority="urgent", due_date=(today - timedelta(days=2)).isoformat())
    await create_task(client, org, project["id"], title="Done but late", status="done", due_date=(today - timedelta(days=5)).isoformat())
    await create_task(client, org, project["id"], title="100% coverage_goal", priority="low", due_date=(today + timedelta(days=3)).isoformat())
    await create_task(client, org, project["id"], title="Someday", status="in_progress")

    async def titles(query: str) -> list[str]:
        r = await client.get(tasks_path(org, project, query), headers=org.owner.headers)
        assert r.status_code == 200, r.text
        return [t["title"] for t in r.json()["items"]]

    assert await titles("?status=in_progress") == ["Someday"]
    assert await titles("?priority=urgent") == ["Overdue bug"]
    assert await titles("?overdue=true") == ["Overdue bug"]  # done tasks are never overdue
    assert await titles("?q=COVERAGE") == ["100% coverage_goal"]  # case-insensitive
    assert await titles("?q=0%25") == ["100% coverage_goal"]  # "%" is matched literally, not as a wildcard
    assert await titles("?q=_") == ["100% coverage_goal"]  # "_" too
    assert await titles(f"?due_after={today.isoformat()}") == ["100% coverage_goal"]
    assert await titles("?sort=due_date") == ["Done but late", "Overdue bug", "100% coverage_goal", "Someday"]  # undated last
    assert (await titles("?sort=-priority"))[0] == "Overdue bug"

    bad_range = await client.get(
        tasks_path(org, project, f"?due_after={today.isoformat()}&due_before={(today - timedelta(days=1)).isoformat()}"),
        headers=org.owner.headers,
    )
    assert bad_range.status_code == 400


async def test_pagination(client: httpx.AsyncClient, org: Org, project: dict):
    for i in range(5):
        await create_task(client, org, project["id"], title=f"T{i}")
    page = (await client.get(tasks_path(org, project, "?limit=2&offset=2"), headers=org.owner.headers)).json()
    assert (page["total"], page["limit"], page["offset"], [t["title"] for t in page["items"]]) == (5, 2, 2, ["T2", "T3"])
    assert (await client.get(tasks_path(org, project, "?limit=201"), headers=org.owner.headers)).status_code == 422


# ── Subtasks and deletion ─────────────────────────────────────────────────────


async def test_subtask_rules(client: httpx.AsyncClient, org: Org, project: dict):
    parent = await create_task(client, org, project["id"], title="Parent")
    child = await create_task(client, org, project["id"], title="Child", parent_task_id=parent["id"])
    grandchild = await create_task(client, org, project["id"], title="Grandchild", parent_task_id=child["id"])
    elsewhere = await create_task(client, org, (await create_project(client, org, key="OPS"))["id"])

    patch = lambda tid, body: client.patch(org.path(f"/tasks/{tid}"), json=body, headers=org.owner.headers)  # noqa: E731
    assert (await patch(parent["id"], {"parent_task_id": parent["id"]})).status_code == 400  # itself
    assert (await patch(parent["id"], {"parent_task_id": grandchild["id"]})).status_code == 400  # a descendant: cycle
    assert (await patch(child["id"], {"parent_task_id": elsewhere["id"]})).status_code == 400  # another project

    listed = await client.get(tasks_path(org, project, f"?parent_task_id={parent['id']}"), headers=org.owner.headers)
    assert [t["title"] for t in listed.json()["items"]] == ["Child"]


async def test_delete_removes_whole_subtree(client: httpx.AsyncClient, org: Org, project: dict):
    parent = await create_task(client, org, project["id"], title="Parent")
    child = await create_task(client, org, project["id"], title="Child", parent_task_id=parent["id"])
    grandchild = await create_task(client, org, project["id"], title="Grandchild", parent_task_id=child["id"])
    keep = await create_task(client, org, project["id"], title="Unrelated")

    assert (await client.delete(org.path(f"/tasks/{parent['id']}"), headers=org.owner.headers)).status_code == 204
    for t in (parent, child, grandchild):
        assert (await client.get(org.path(f"/tasks/{t['id']}"), headers=org.owner.headers)).status_code == 404
    remaining = (await client.get(tasks_path(org, project), headers=org.owner.headers)).json()
    assert [t["id"] for t in remaining["items"]] == [keep["id"]] and remaining["total"] == 1
    # Deleted tasks can't be re-parented onto.
    r = await client.patch(org.path(f"/tasks/{keep['id']}"), json={"parent_task_id": parent["id"]}, headers=org.owner.headers)
    assert r.status_code == 400


# ── Notifications produced by task changes ────────────────────────────────────


async def test_assignment_and_status_change_notify_the_assignee(client: httpx.AsyncClient, org: Org, project: dict, register: RegisterFn):
    teammate = await register("Teammate")
    await add_org_member(org.org_id, teammate.id, OrgRole.MEMBER)
    await add_workspace_member(org.org_id, org.workspace_id, teammate.id, WorkspaceRole.MEMBER)
    task = await create_task(client, org, project["id"], title="Ship it", assignee_id=teammate.id)
    await client.put(org.path(f"/tasks/{task['id']}/status"), json={"status": "in_review"}, headers=org.owner.headers)

    inbox = (await client.get(org.path("/notifications"), headers=teammate.headers)).json()
    assert [n["type"] for n in inbox["items"]] == ["task_status_changed", "task_assigned"]  # newest first
    assert inbox["unread_count"] == 2
    expected = {"actor_name": "Olivia Owner", "task_key": "WEB-1", "old_status": "todo", "new_status": "in_review"}
    assert inbox["items"][0]["data"].items() >= expected.items()
    # The actor never notifies themselves.
    assert (await client.get(org.path("/notifications"), headers=org.owner.headers)).json()["total"] == 0
