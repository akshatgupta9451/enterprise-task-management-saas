import uuid

from fastapi import APIRouter, status

from app.core.deps import DbSession, OrgAdmin, OrgMembership, OrgWriter, Pagination
from app.schemas.common import Page
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate
from app.services.project_service import ProjectService

router = APIRouter(prefix="/orgs/{org_id}/projects", tags=["projects"])


@router.get("", response_model=Page[ProjectRead])
async def list_projects(
    org_id: uuid.UUID,
    _: OrgMembership,
    db: DbSession,
    page: Pagination,
    workspace_id: uuid.UUID | None = None,
    include_archived: bool = False,
):
    items, total = await ProjectService(db).list_for_org(
        org_id,
        workspace_id=workspace_id,
        include_archived=include_archived,
        limit=page.limit,
        offset=page.offset,
    )
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project(org_id: uuid.UUID, data: ProjectCreate, member: OrgWriter, db: DbSession):
    return await ProjectService(db).create(org_id, data, owner_id=member.user_id)


@router.get("/{project_id}", response_model=ProjectRead)
async def get_project(org_id: uuid.UUID, project_id: uuid.UUID, _: OrgMembership, db: DbSession):
    return await ProjectService(db).get(org_id, project_id)


@router.patch("/{project_id}", response_model=ProjectRead)
async def update_project(
    org_id: uuid.UUID, project_id: uuid.UUID, data: ProjectUpdate, _: OrgWriter, db: DbSession
):
    return await ProjectService(db).update(org_id, project_id, data)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(org_id: uuid.UUID, project_id: uuid.UUID, _: OrgAdmin, db: DbSession) -> None:
    await ProjectService(db).delete(org_id, project_id)
