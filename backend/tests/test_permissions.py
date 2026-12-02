"""Who can see and change what.

One organization with a workspace-visible project (PUB) and a private one (PRIV), and a
cast covering every way of getting (or not getting) access. Each role is checked against
both projects for reading and writing tasks and comments. Hidden things answer 404 (so
they can't be probed); visible-but-read-only things answer 403.
"""

from dataclasses import dataclass

import httpx
import pytest

from app.models import OrgRole, ProjectRole, WorkspaceRole

from .conftest import (
    Account,
    Org,
    RegisterFn,
    add_org_member,
    add_project_member,
    add_workspace_member,
    create_project,
    create_task,
)


@dataclass
class World:
    org: Org
    people: dict[str, Account]
    projects: dict[str, dict]  # "PUB" / "PRIV"
    tasks: dict[str, dict]  # one task per project


@pytest.fixture
async def world(client: httpx.AsyncClient, org: Org, register: RegisterFn) -> World:
    pub = await create_project(client, org, key="PUB", visibility="workspace")
    priv = await create_project(client, org, key="PRIV", visibility="private")

    async def person(name: str, org_role: OrgRole, ws_role: WorkspaceRole | None = None, priv_role: ProjectRole | None = None):
        acct = await register(name)
        await add_org_member(org.org_id, acct.id, org_role)
        if ws_role:
            await add_workspace_member(org.org_id, org.workspace_id, acct.id, ws_role)
        if priv_role:
            await add_project_member(org.org_id, priv["id"], acct.id, priv_role)
        return acct

    people = {
        "owner": org.owner,
        "org_admin": await person("Org Admin", OrgRole.ADMIN),
        "ws_admin": await person("Workspace Admin", OrgRole.MEMBER, WorkspaceRole.ADMIN),
        "ws_member": await person("Workspace Member", OrgRole.MEMBER, WorkspaceRole.MEMBER),
        "ws_viewer": await person("Workspace Viewer", OrgRole.MEMBER, WorkspaceRole.VIEWER),
        "no_workspace": await person("No Workspace", OrgRole.MEMBER),
        "priv_editor": await person("Private Editor", OrgRole.MEMBER, None, ProjectRole.EDITOR),
        "priv_viewer": await person("Private Viewer", OrgRole.MEMBER, WorkspaceRole.MEMBER, ProjectRole.VIEWER),
        "guest": await person("Guest", OrgRole.GUEST, WorkspaceRole.MEMBER),  # workspace roles don't apply to guests
        "guest_editor": await person("Guest Editor", OrgRole.GUEST, None, ProjectRole.EDITOR),
        "outsider": await register("Outsider", org="Elsewhere"),
    }
    tasks = {"PUB": await create_task(client, org, pub["id"]), "PRIV": await create_task(client, org, priv["id"])}
    return World(org=org, people=people, projects={"PUB": pub, "PRIV": priv}, tasks=tasks)


# (read, write) status codes for each role, per project.
# read  = GET the task (and list the project's tasks / comments)
# write = create, update and delete tasks; add comments
OK, HIDDEN, READ_ONLY = 200, 404, 403
EXPECTED = {
    #                PUB (workspace-visible)    PRIV (private)
    "owner":        {"PUB": (OK, OK),           "PRIV": (OK, OK)},
    "org_admin":    {"PUB": (OK, OK),           "PRIV": (OK, OK)},
    "ws_admin":     {"PUB": (OK, OK),           "PRIV": (OK, OK)},  # workspace admins see private projects too
    "ws_member":    {"PUB": (OK, OK),           "PRIV": (HIDDEN, HIDDEN)},
    "ws_viewer":    {"PUB": (OK, READ_ONLY),    "PRIV": (HIDDEN, HIDDEN)},
    "no_workspace": {"PUB": (HIDDEN, HIDDEN),   "PRIV": (HIDDEN, HIDDEN)},
    "priv_editor":  {"PUB": (HIDDEN, HIDDEN),   "PRIV": (OK, OK)},
    "priv_viewer":  {"PUB": (OK, OK),           "PRIV": (OK, READ_ONLY)},  # strongest role wins per project
    "guest":        {"PUB": (HIDDEN, HIDDEN),   "PRIV": (HIDDEN, HIDDEN)},
    "guest_editor": {"PUB": (HIDDEN, HIDDEN),   "PRIV": (OK, OK)},
    "outsider":     {"PUB": (HIDDEN, HIDDEN),   "PRIV": (HIDDEN, HIDDEN)},  # not in the org at all
}
CASES = [(role, project) for role in EXPECTED for project in ("PUB", "PRIV")]


@pytest.mark.parametrize("role, project", CASES, ids=[f"{r}-{p}" for r, p in CASES])
async def test_task_access(client: httpx.AsyncClient, world: World, role: str, project: str):
    read, write = EXPECTED[role][project]
    who = world.people[role]
    org, task, proj = world.org, world.tasks[project], world.projects[project]
    h = who.headers

    # Reading
    assert (await client.get(org.path(f"/tasks/{task['id']}"), headers=h)).status_code == read
    assert (await client.get(org.path(f"/projects/{proj['id']}/tasks"), headers=h)).status_code == read
    assert (await client.get(org.path(f"/tasks/{task['id']}/comments"), headers=h)).status_code == read

    # Writing (201/200/204 on success; the expected error code otherwise)
    created = await client.post(org.path(f"/projects/{proj['id']}/tasks"), json={"title": "New"}, headers=h)
    assert created.status_code == (201 if write == OK else write)
    assert (await client.patch(org.path(f"/tasks/{task['id']}"), json={"title": "Edited"}, headers=h)).status_code == write
    assert (await client.put(org.path(f"/tasks/{task['id']}/status"), json={"status": "in_progress"}, headers=h)).status_code == write
    commented = await client.post(org.path(f"/tasks/{task['id']}/comments"), json={"body": "Hi"}, headers=h)
    assert commented.status_code == (201 if write == OK else write)
    deleted = await client.delete(org.path(f"/tasks/{task['id']}"), headers=h)
    assert deleted.status_code == (204 if write == OK else write)


async def test_hidden_and_read_only_never_change_data(client: httpx.AsyncClient, world: World):
    """Rejected writes really are rejected: the task is untouched afterwards."""
    org, task = world.org, world.tasks["PUB"]
    for role in ("ws_viewer", "no_workspace", "guest", "outsider"):
        await client.patch(org.path(f"/tasks/{task['id']}"), json={"title": f"hacked by {role}"}, headers=world.people[role].headers)
    after = (await client.get(org.path(f"/tasks/{task['id']}"), headers=org.owner.headers)).json()
    assert after["title"] == task["title"]


async def test_cannot_reach_another_orgs_task_through_your_own_org(client: httpx.AsyncClient, world: World):
    outsider = world.people["outsider"]
    task = world.tasks["PUB"]
    assert (await client.get(f"/orgs/{outsider.org_id}/tasks/{task['id']}", headers=outsider.headers)).status_code == 404


async def test_comment_deletion_rules(client: httpx.AsyncClient, world: World):
    org, task = world.org, world.tasks["PUB"]
    member, other = world.people["ws_member"], world.people["ws_admin"]
    comment = (await client.post(org.path(f"/tasks/{task['id']}/comments"), json={"body": "mine"}, headers=member.headers)).json()
    # Another editor can't delete it...
    assert (await client.delete(org.path(f"/comments/{comment['id']}"), headers=world.people["priv_viewer"].headers)).status_code == 403
    # ...but the author and a project admin (here: workspace admin) can.
    assert (await client.delete(org.path(f"/comments/{comment['id']}"), headers=other.headers)).status_code == 204
    second = (await client.post(org.path(f"/tasks/{task['id']}/comments"), json={"body": "again"}, headers=member.headers)).json()
    assert (await client.delete(org.path(f"/comments/{second['id']}"), headers=member.headers)).status_code == 204


async def test_notifications_are_private_to_their_recipient(client: httpx.AsyncClient, world: World):
    org = world.org
    member = world.people["ws_member"]
    await client.put(org.path(f"/tasks/{world.tasks['PUB']['id']}/assignee"), json={"assignee_id": member.id}, headers=org.owner.headers)
    note = (await client.get(org.path("/notifications"), headers=member.headers)).json()["items"][0]
    # Someone else can neither see it nor mark it read.
    assert (await client.get(org.path("/notifications"), headers=world.people["ws_admin"].headers)).json()["total"] == 0
    assert (await client.patch(org.path(f"/notifications/{note['id']}"), json={"read": True}, headers=world.people["ws_admin"].headers)).status_code == 404


async def test_no_notification_about_a_project_the_recipient_cannot_see(client: httpx.AsyncClient, world: World):
    org, member = world.org, world.people["ws_member"]
    task = world.tasks["PUB"]
    await client.put(org.path(f"/tasks/{task['id']}/assignee"), json={"assignee_id": member.id}, headers=org.owner.headers)
    # The project goes private; the assignee (workspace member only) loses access...
    await client.patch(org.path(f"/projects/{world.projects['PUB']['id']}"), json={"visibility": "private"}, headers=org.owner.headers)
    await client.post(org.path(f"/tasks/{task['id']}/comments"), json={"body": "secret plans"}, headers=org.owner.headers)
    # ...so the comment is not leaked to them through a notification.
    types = [n["type"] for n in (await client.get(org.path("/notifications"), headers=member.headers)).json()["items"]]
    assert types == ["task_assigned"]


async def test_analytics_only_counts_visible_projects(client: httpx.AsyncClient, world: World):
    org = world.org
    as_member = (await client.get(org.path("/analytics?days=7"), headers=world.people["ws_member"].headers)).json()
    as_owner = (await client.get(org.path("/analytics?days=7"), headers=org.owner.headers)).json()
    assert [p["key"] for p in as_member["projects"]] == ["PUB"]
    assert sorted(p["key"] for p in as_owner["projects"]) == ["PRIV", "PUB"]
    assert (await client.get(org.path(f"/analytics?project_id={world.projects['PRIV']['id']}"), headers=world.people["ws_member"].headers)).status_code == 404
