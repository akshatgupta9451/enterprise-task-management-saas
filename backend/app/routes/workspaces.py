import uuid

from fastapi import APIRouter, status

from app.core.deps import DbSession, OrgMembership, OrgWriter
from app.models import Workspace, WorkspaceRole
from app.schemas.workspace import WorkspaceCreate, WorkspaceRead, WorkspaceWithRole
from app.services.workspace_service import WorkspaceService

router = APIRouter(prefix="/orgs/{org_id}/workspaces", tags=["workspaces"])


def _with_role(workspace: Workspace, role: WorkspaceRole | None) -> WorkspaceWithRole:
    return WorkspaceWithRole(**WorkspaceRead.model_validate(workspace).model_dump(), role=role)


@router.get("", response_model=list[WorkspaceWithRole])
async def list_workspaces(membership: OrgMembership, db: DbSession):
    rows = await WorkspaceService(db).list_for_member(membership)
    return [_with_role(ws, role) for ws, role in rows]


@router.post("", response_model=WorkspaceWithRole, status_code=status.HTTP_201_CREATED)
async def create_workspace(org_id: uuid.UUID, data: WorkspaceCreate, member: OrgWriter, db: DbSession):
    workspace = await WorkspaceService(db).create(org_id, data, creator_id=member.user_id)
    return _with_role(workspace, WorkspaceRole.ADMIN)


@router.get("/{workspace_id}", response_model=WorkspaceWithRole)
async def get_workspace(workspace_id: uuid.UUID, membership: OrgMembership, db: DbSession):
    workspace, role = await WorkspaceService(db).get_for_member(membership, workspace_id)
    return _with_role(workspace, role)
