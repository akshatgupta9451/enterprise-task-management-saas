"""Project API: create, read, update, archive, delete, and who may do each."""

import httpx
import pytest

from app.models import OrgRole, WorkspaceRole

from .conftest import Org, RegisterFn, add_org_member, add_workspace_member, create_project, create_task


async def _member(org: Org, register: RegisterFn, role: OrgRole, ws_role: WorkspaceRole | None = None, name: str = "M"):
    acct = await register(name)
    await add_org_member(org.org_id, acct.id, role)
    if ws_role:
        await add_workspace_member(org.org_id, org.workspace_id, acct.id, ws_role)
    return acct


# ── Create ────────────────────────────────────────────────────────────────────


async def test_create_project(client: httpx.AsyncClient, org: Org):
    r = await client.post(
        org.path("/projects"),
        json={"workspace_id": org.workspace_id, "key": "ENG", "name": "Engineering", "description": "Core platform"},
        headers=org.owner.headers,
    )
    assert r.status_code == 201
    p = r.json()
    assert (p["key"], p["name"], p["visibility"], p["owner_id"], p["archived_at"]) == ("ENG", "Engineering", "workspace", org.owner.id, None)
    assert r.headers.get("content-type", "").startswith("application/json")


@pytest.mark.parametrize("key", ["eng", "E", "1ENG", "ENGINEERING1", "EN-G"])
async def test_project_key_format_is_validated(client: httpx.AsyncClient, org: Org, key: str):
    r = await client.post(org.path("/projects"), json={"workspace_id": org.workspace_id, "key": key, "name": "X"}, headers=org.owner.headers)
    assert r.status_code == 422


async def test_project_key_is_unique_per_org(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    await create_project(client, org, key="WEB")
    r = await client.post(org.path("/projects"), json={"workspace_id": org.workspace_id, "key": "WEB", "name": "Again"}, headers=org.owner.headers)
    assert r.status_code == 409

    # Another organization may use the same key.
    other = await register("Other", org="Other Co")
    ws = (await client.get(f"/orgs/{other.org_id}/workspaces", headers=other.headers)).json()[0]["id"]
    r = await client.post(f"/orgs/{other.org_id}/projects", json={"workspace_id": ws, "key": "WEB", "name": "Theirs"}, headers=other.headers)
    assert r.status_code == 201


async def test_cannot_create_project_in_another_orgs_workspace(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    other = await register("Other", org="Other Co")
    foreign_ws = (await client.get(f"/orgs/{other.org_id}/workspaces", headers=other.headers)).json()[0]["id"]
    r = await client.post(org.path("/projects"), json={"workspace_id": foreign_ws, "key": "ENG", "name": "X"}, headers=org.owner.headers)
    assert r.status_code == 404


async def test_creator_becomes_project_admin_of_their_private_project(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    member = await _member(org, register, OrgRole.MEMBER, WorkspaceRole.MEMBER)
    project = await create_project(client, org, member, key="SEC", visibility="private")
    # Private projects aren't visible to workspace members by default, but the creator is its admin.
    task = await create_task(client, org, project["id"], member, title="Rotate keys")
    assert task["number"] == 1


@pytest.mark.parametrize(
    "role, ws_role, expected",
    [
        (OrgRole.OWNER, None, 201),
        (OrgRole.ADMIN, None, 201),
        (OrgRole.MEMBER, WorkspaceRole.MEMBER, 201),
        (OrgRole.GUEST, None, 403),
    ],
)
async def test_who_can_create_projects(client: httpx.AsyncClient, org: Org, register: RegisterFn, role, ws_role, expected):
    actor = org.owner if role == OrgRole.OWNER else await _member(org, register, role, ws_role)
    r = await client.post(org.path("/projects"), json={"workspace_id": org.workspace_id, "key": "NEW", "name": "N"}, headers=actor.headers)
    assert r.status_code == expected


# ── Read ──────────────────────────────────────────────────────────────────────


async def test_list_projects_sorted_and_paginated(client: httpx.AsyncClient, org: Org):
    for key in ["CCC", "AAA", "BBB"]:
        await create_project(client, org, key=key)
    page = (await client.get(org.path("/projects?limit=2"), headers=org.owner.headers)).json()
    assert page["total"] == 3 and page["limit"] == 2
    assert [p["key"] for p in page["items"]] == ["AAA", "BBB"]  # by name
    rest = (await client.get(org.path("/projects?limit=2&offset=2"), headers=org.owner.headers)).json()
    assert [p["key"] for p in rest["items"]] == ["CCC"]


async def test_archived_projects_hidden_unless_requested(client: httpx.AsyncClient, org: Org):
    await create_project(client, org, key="LIVE")
    old = await create_project(client, org, key="OLD")
    r = await client.patch(org.path(f"/projects/{old['id']}"), json={"archived": True}, headers=org.owner.headers)
    assert r.status_code == 200 and r.json()["archived_at"] is not None

    async def keys(query: str = "") -> list[str]:
        page = (await client.get(org.path(f"/projects{query}"), headers=org.owner.headers)).json()
        return sorted(p["key"] for p in page["items"])

    assert await keys() == ["LIVE"]
    assert await keys("?include_archived=true") == ["LIVE", "OLD"]

    r = await client.patch(org.path(f"/projects/{old['id']}"), json={"archived": False}, headers=org.owner.headers)
    assert r.json()["archived_at"] is None
    assert await keys() == ["LIVE", "OLD"]


async def test_unknown_project_is_404(client: httpx.AsyncClient, org: Org):
    r = await client.get(org.path("/projects/00000000-0000-0000-0000-000000000000"), headers=org.owner.headers)
    assert r.status_code == 404


async def test_projects_are_isolated_between_organizations(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    project = await create_project(client, org)
    outsider = await register("Outsider", org="Elsewhere")
    # Not a member of the org at all: 404 (not 403), so org ids can't be probed.
    assert (await client.get(org.path("/projects"), headers=outsider.headers)).status_code == 404
    assert (await client.get(org.path(f"/projects/{project['id']}"), headers=outsider.headers)).status_code == 404
    # And the project isn't reachable through the outsider's own org either.
    assert (await client.get(f"/orgs/{outsider.org_id}/projects/{project['id']}", headers=outsider.headers)).status_code == 404


# ── Update / archive / delete ─────────────────────────────────────────────────


async def test_update_project_patch_semantics(client: httpx.AsyncClient, org: Org):
    project = await create_project(client, org)
    r = await client.patch(org.path(f"/projects/{project['id']}"), json={"description": "New"}, headers=org.owner.headers)
    assert r.status_code == 200
    assert (r.json()["name"], r.json()["description"]) == (project["name"], "New")  # name untouched
    r = await client.patch(org.path(f"/projects/{project['id']}"), json={"description": None}, headers=org.owner.headers)
    assert r.json()["description"] is None  # explicit null clears
    r = await client.patch(org.path(f"/projects/{project['id']}"), json={"name": None}, headers=org.owner.headers)
    assert r.status_code == 422  # name can't be cleared


async def test_archived_project_tasks_are_read_only(client: httpx.AsyncClient, org: Org):
    project = await create_project(client, org)
    task = await create_task(client, org, project["id"])
    await client.patch(org.path(f"/projects/{project['id']}"), json={"archived": True}, headers=org.owner.headers)

    assert (await client.get(org.path(f"/tasks/{task['id']}"), headers=org.owner.headers)).status_code == 200
    blocked = [
        await client.post(org.path(f"/projects/{project['id']}/tasks"), json={"title": "New"}, headers=org.owner.headers),
        await client.patch(org.path(f"/tasks/{task['id']}"), json={"title": "Edit"}, headers=org.owner.headers),
        await client.put(org.path(f"/tasks/{task['id']}/status"), json={"status": "done"}, headers=org.owner.headers),
        await client.delete(org.path(f"/tasks/{task['id']}"), headers=org.owner.headers),
    ]
    assert [r.status_code for r in blocked] == [400, 400, 400, 400]


async def test_delete_project_removes_its_tasks(client: httpx.AsyncClient, org: Org):
    project = await create_project(client, org)
    task = await create_task(client, org, project["id"])
    assert (await client.delete(org.path(f"/projects/{project['id']}"), headers=org.owner.headers)).status_code == 204
    assert (await client.get(org.path(f"/projects/{project['id']}"), headers=org.owner.headers)).status_code == 404
    assert (await client.get(org.path(f"/tasks/{task['id']}"), headers=org.owner.headers)).status_code == 404


@pytest.mark.parametrize(
    "role, ws_role, expected",
    [(OrgRole.ADMIN, None, 204), (OrgRole.MEMBER, WorkspaceRole.ADMIN, 403), (OrgRole.GUEST, None, 403)],
)
async def test_only_org_owners_and_admins_delete_projects(client: httpx.AsyncClient, org: Org, register: RegisterFn, role, ws_role, expected):
    project = await create_project(client, org)
    actor = await _member(org, register, role, ws_role)
    assert (await client.delete(org.path(f"/projects/{project['id']}"), headers=actor.headers)).status_code == expected


# ── Known gaps (documented; strict xfail flips to a failure once fixed, as a reminder) ──


@pytest.mark.xfail(strict=True, reason="Project list/get use org membership, not project visibility (see README 'Known limitations')")
async def test_private_project_hidden_from_non_members(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    await create_project(client, org, key="SEC", visibility="private")
    member = await _member(org, register, OrgRole.MEMBER, WorkspaceRole.MEMBER)
    keys = [p["key"] for p in (await client.get(org.path("/projects"), headers=member.headers)).json()["items"]]
    assert "SEC" not in keys


@pytest.mark.xfail(strict=True, reason="Project update uses the org-level writer check, not the project role")
async def test_workspace_viewer_cannot_rename_project(client: httpx.AsyncClient, org: Org, register: RegisterFn):
    project = await create_project(client, org)
    viewer = await _member(org, register, OrgRole.MEMBER, WorkspaceRole.VIEWER)
    r = await client.patch(org.path(f"/projects/{project['id']}"), json={"name": "Renamed"}, headers=viewer.headers)
    assert r.status_code == 403
