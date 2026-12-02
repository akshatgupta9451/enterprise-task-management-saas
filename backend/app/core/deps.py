"""Reusable FastAPI dependencies: DB session, auth, org access, pagination."""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError, NotFoundError, PermissionDeniedError
from app.core.security import decode_access_token
from app.database import get_db
from app.models import OrgMember, OrgRole, User

DbSession = Annotated[AsyncSession, Depends(get_db)]

_bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if credentials is None:
        raise AuthenticationError("Missing bearer token")
    user_id = decode_access_token(credentials.credentials)
    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("User not found or inactive")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_org_membership(org_id: uuid.UUID, user: CurrentUser, db: DbSession) -> OrgMember:
    """Resolve the caller's membership in the `{org_id}` path parameter's org."""
    membership = await db.get(OrgMember, (org_id, user.id))
    if membership is None:
        # 404 rather than 403 so non-members can't probe which orgs exist.
        raise NotFoundError("Organization not found")
    return membership


OrgMembership = Annotated[OrgMember, Depends(get_org_membership)]


def require_org_role(*allowed: OrgRole) -> Callable[..., Awaitable[OrgMember]]:
    async def checker(membership: OrgMembership) -> OrgMember:
        if membership.role not in allowed:
            raise PermissionDeniedError("Your role does not allow this action")
        return membership

    return checker


OrgWriter = Annotated[OrgMember, Depends(require_org_role(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER))]
OrgAdmin = Annotated[OrgMember, Depends(require_org_role(OrgRole.OWNER, OrgRole.ADMIN))]


@dataclass(frozen=True)
class PageParams:
    limit: int
    offset: int


def get_page_params(
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageParams:
    return PageParams(limit=limit, offset=offset)


Pagination = Annotated[PageParams, Depends(get_page_params)]
