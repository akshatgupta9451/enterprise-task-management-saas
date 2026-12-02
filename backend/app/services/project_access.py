"""Effective project roles, derived from org, workspace and project memberships."""

import uuid

from sqlalchemy import Select, and_, or_, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    OrgRole,
    Project,
    ProjectMember,
    ProjectRole,
    ProjectVisibility,
    WorkspaceMember,
    WorkspaceRole,
)

_RANK = {ProjectRole.VIEWER: 0, ProjectRole.EDITOR: 1, ProjectRole.ADMIN: 2}

_FROM_WORKSPACE_ROLE = {
    WorkspaceRole.ADMIN: ProjectRole.ADMIN,
    WorkspaceRole.MEMBER: ProjectRole.EDITOR,
    WorkspaceRole.VIEWER: ProjectRole.VIEWER,
}


async def project_role(
    db: AsyncSession, project: Project, user_id: uuid.UUID, org_role: OrgRole
) -> ProjectRole | None:
    """The strongest role a user has on a project, or None if they can't see it.

    - org owners/admins: admin on every project
    - explicit project membership: that role
    - workspace admins: admin on every project in the workspace, private ones included
    - workspace members/viewers: editor/viewer on projects with workspace visibility
    - org guests: only explicit project membership counts
    """
    if org_role in (OrgRole.OWNER, OrgRole.ADMIN):
        return ProjectRole.ADMIN

    roles: list[ProjectRole] = []
    if (pm := await db.get(ProjectMember, (project.id, user_id))) is not None:
        roles.append(pm.role)
    if org_role != OrgRole.GUEST:
        wm = await db.get(WorkspaceMember, (project.workspace_id, user_id))
        if wm is not None and (
            wm.role == WorkspaceRole.ADMIN or project.visibility == ProjectVisibility.WORKSPACE
        ):
            roles.append(_FROM_WORKSPACE_ROLE[wm.role])
    return max(roles, key=_RANK.__getitem__, default=None)


def visible_project_ids(
    org_id: uuid.UUID, user_id: uuid.UUID, org_role: OrgRole, *, include_archived: bool = True
) -> Select[tuple[uuid.UUID]]:
    """SELECT of every project id in the org the user can see, for aggregate queries.

    Must agree with `project_role` above: anything this returns has a non-None role there.
    Filter here rather than on the result: the result may be a UNION, and a WHERE on
    `Project` added outside it would cross-join `projects` instead of filtering.
    """
    in_org = select(Project.id).where(Project.org_id == org_id)
    if not include_archived:
        in_org = in_org.where(Project.archived_at.is_(None))
    if org_role in (OrgRole.OWNER, OrgRole.ADMIN):
        return in_org
    explicit = in_org.join(
        ProjectMember, and_(ProjectMember.project_id == Project.id, ProjectMember.user_id == user_id)
    )
    if org_role == OrgRole.GUEST:
        return explicit
    via_workspace = in_org.join(
        WorkspaceMember,
        and_(WorkspaceMember.workspace_id == Project.workspace_id, WorkspaceMember.user_id == user_id),
    ).where(or_(WorkspaceMember.role == WorkspaceRole.ADMIN, Project.visibility == ProjectVisibility.WORKSPACE))
    return select(union(explicit, via_workspace).subquery().c.id)
