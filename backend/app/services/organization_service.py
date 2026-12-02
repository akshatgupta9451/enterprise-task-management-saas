import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models import Organization, OrgMember, OrgRole
from app.services.slugs import unique_slug
from app.services.workspace_service import DEFAULT_WORKSPACE_NAME, WorkspaceService


class OrganizationService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_for_user(self, user_id: uuid.UUID) -> list[tuple[Organization, OrgRole]]:
        rows = await self.db.execute(
            select(Organization, OrgMember.role)
            .join(OrgMember, OrgMember.org_id == Organization.id)
            .where(OrgMember.user_id == user_id)
            .order_by(Organization.name)
        )
        return [(org, role) for org, role in rows.all()]

    async def get(self, org_id: uuid.UUID) -> Organization:
        org = await self.db.get(Organization, org_id)
        if org is None:
            raise NotFoundError("Organization not found")
        return org

    async def create(self, name: str, owner_id: uuid.UUID) -> Organization:
        org = await self.add_organization(name, owner_id=owner_id)
        await self.db.commit()
        return org

    async def add_organization(self, name: str, *, owner_id: uuid.UUID) -> Organization:
        """Stage an org, its owner membership and a default workspace without committing
        (for use inside larger transactions)."""
        org = Organization(
            name=name.strip(), slug=await unique_slug(self.db, Organization.slug, name, fallback="org")
        )
        self.db.add(org)
        await self.db.flush()
        self.db.add(OrgMember(org_id=org.id, user_id=owner_id, role=OrgRole.OWNER))
        await self.db.flush()
        await WorkspaceService(self.db).add_workspace(org.id, DEFAULT_WORKSPACE_NAME, creator_id=owner_id)
        return org
