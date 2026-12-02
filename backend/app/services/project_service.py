import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, ConflictError, NotFoundError
from app.database import utcnow
from app.models import Project, ProjectMember, ProjectRole
from app.schemas.project import ProjectCreate, ProjectUpdate
from app.services.workspace_service import WorkspaceService


class ProjectService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_for_org(
        self,
        org_id: uuid.UUID,
        *,
        workspace_id: uuid.UUID | None = None,
        include_archived: bool,
        limit: int,
        offset: int,
    ) -> tuple[list[Project], int]:
        stmt = select(Project).where(Project.org_id == org_id)
        if workspace_id is not None:
            stmt = stmt.where(Project.workspace_id == workspace_id)
        if not include_archived:
            stmt = stmt.where(Project.archived_at.is_(None))

        total = await self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = await self.db.scalars(stmt.order_by(Project.name).limit(limit).offset(offset))
        return list(items), total

    async def get(self, org_id: uuid.UUID, project_id: uuid.UUID, *, for_update: bool = False) -> Project:
        stmt = select(Project).where(Project.id == project_id, Project.org_id == org_id)
        if for_update:
            stmt = stmt.with_for_update()
        project = await self.db.scalar(stmt)
        if project is None:
            raise NotFoundError("Project not found")
        return project

    async def create(self, org_id: uuid.UUID, data: ProjectCreate, owner_id: uuid.UUID) -> Project:
        workspace = await WorkspaceService(self.db).get(org_id, data.workspace_id)
        if workspace.archived_at is not None:
            raise BadRequestError("Cannot add projects to an archived workspace")
        exists = await self.db.scalar(
            select(Project.id).where(Project.org_id == org_id, Project.key == data.key)
        )
        if exists:
            raise ConflictError(f"A project with key '{data.key}' already exists")

        project = Project(org_id=org_id, owner_id=owner_id, **data.model_dump())
        self.db.add(project)
        await self.db.flush()
        self.db.add(
            ProjectMember(project_id=project.id, user_id=owner_id, org_id=org_id, role=ProjectRole.ADMIN)
        )
        await self.db.commit()
        return project

    async def update(self, org_id: uuid.UUID, project_id: uuid.UUID, data: ProjectUpdate) -> Project:
        project = await self.get(org_id, project_id)
        changes = data.model_dump(exclude_unset=True)

        if "archived" in changes:
            archived = changes.pop("archived")
            if archived and project.archived_at is None:
                project.archived_at = utcnow()
            elif archived is False:
                project.archived_at = None

        for field, value in changes.items():
            setattr(project, field, value)
        await self.db.commit()
        return project

    async def delete(self, org_id: uuid.UUID, project_id: uuid.UUID) -> None:
        project = await self.get(org_id, project_id)
        await self.db.delete(project)  # tasks are removed by ON DELETE CASCADE
        await self.db.commit()
