import uuid

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models import OrgMember, OrgRole, Workspace, WorkspaceMember, WorkspaceRole
from app.schemas.workspace import WorkspaceCreate
from app.services.slugs import unique_slug

DEFAULT_WORKSPACE_NAME = "General"
ORG_WIDE_ROLES = (OrgRole.OWNER, OrgRole.ADMIN)


class WorkspaceService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_for_member(self, membership: OrgMember) -> list[tuple[Workspace, WorkspaceRole | None]]:
        """Workspaces visible to an org member, with their workspace role.

        Org owners/admins see every workspace (role is None where they aren't an
        explicit member); everyone else sees only workspaces they belong to.
        """
        stmt = (
            select(Workspace, WorkspaceMember.role)
            .outerjoin(
                WorkspaceMember,
                and_(
                    WorkspaceMember.workspace_id == Workspace.id,
                    WorkspaceMember.user_id == membership.user_id,
                ),
            )
            .where(Workspace.org_id == membership.org_id, Workspace.archived_at.is_(None))
            .order_by(Workspace.name)
        )
        if membership.role not in ORG_WIDE_ROLES:
            stmt = stmt.where(WorkspaceMember.user_id.is_not(None))
        rows = await self.db.execute(stmt)
        return [(ws, role) for ws, role in rows.all()]

    async def get_for_member(
        self, membership: OrgMember, workspace_id: uuid.UUID
    ) -> tuple[Workspace, WorkspaceRole | None]:
        workspace = await self.get(membership.org_id, workspace_id)
        ws_member = await self.db.get(WorkspaceMember, (workspace_id, membership.user_id))
        if ws_member is None and membership.role not in ORG_WIDE_ROLES:
            raise NotFoundError("Workspace not found")
        return workspace, ws_member.role if ws_member else None

    async def get(self, org_id: uuid.UUID, workspace_id: uuid.UUID) -> Workspace:
        workspace = await self.db.scalar(
            select(Workspace).where(Workspace.id == workspace_id, Workspace.org_id == org_id)
        )
        if workspace is None:
            raise NotFoundError("Workspace not found")
        return workspace

    async def create(self, org_id: uuid.UUID, data: WorkspaceCreate, creator_id: uuid.UUID) -> Workspace:
        workspace = await self.add_workspace(
            org_id, data.name, creator_id=creator_id, description=data.description
        )
        await self.db.commit()
        return workspace

    async def add_workspace(
        self, org_id: uuid.UUID, name: str, *, creator_id: uuid.UUID, description: str | None = None
    ) -> Workspace:
        """Stage a workspace with its creator as admin, without committing."""
        workspace = Workspace(
            org_id=org_id,
            name=name.strip(),
            slug=await unique_slug(
                self.db, Workspace.slug, name, Workspace.org_id == org_id, fallback="workspace"
            ),
            description=description,
            created_by_id=creator_id,
        )
        self.db.add(workspace)
        await self.db.flush()
        self.db.add(
            WorkspaceMember(
                workspace_id=workspace.id, user_id=creator_id, org_id=org_id, role=WorkspaceRole.ADMIN
            )
        )
        await self.db.flush()
        return workspace
