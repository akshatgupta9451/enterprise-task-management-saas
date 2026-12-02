import uuid

from fastapi import APIRouter, status

from app.core.deps import CurrentUser, DbSession, OrgMembership
from app.models import Organization, OrgRole
from app.schemas.organization import OrganizationCreate, OrganizationRead, OrganizationWithRole
from app.services.organization_service import OrganizationService

router = APIRouter(prefix="/orgs", tags=["organizations"])


def _with_role(org: Organization, role: OrgRole) -> OrganizationWithRole:
    return OrganizationWithRole(**OrganizationRead.model_validate(org).model_dump(), role=role)


@router.get("", response_model=list[OrganizationWithRole])
async def list_my_orgs(user: CurrentUser, db: DbSession):
    rows = await OrganizationService(db).list_for_user(user.id)
    return [_with_role(org, role) for org, role in rows]


@router.post("", response_model=OrganizationWithRole, status_code=status.HTTP_201_CREATED)
async def create_org(data: OrganizationCreate, user: CurrentUser, db: DbSession):
    org = await OrganizationService(db).create(data.name, owner_id=user.id)
    return _with_role(org, OrgRole.OWNER)


@router.get("/{org_id}", response_model=OrganizationWithRole)
async def get_org(org_id: uuid.UUID, membership: OrgMembership, db: DbSession):
    org = await OrganizationService(db).get(org_id)
    return _with_role(org, membership.role)
