import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AuthenticationError, ConflictError
from app.core.security import (
    burn_password_check,
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.database import utcnow
from app.models import RefreshToken, User
from app.schemas.auth import RegisterRequest
from app.services.organization_service import OrganizationService


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str


@dataclass(frozen=True)
class ClientInfo:
    user_agent: str | None = None
    ip_address: str | None = None


class AuthService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def register(self, data: RegisterRequest) -> User:
        email = data.email.lower()
        if await self.db.scalar(select(User.id).where(User.email == email)):
            raise ConflictError("An account with this email already exists")

        user = User(email=email, password_hash=hash_password(data.password), full_name=data.full_name.strip())
        self.db.add(user)
        await self.db.flush()
        await OrganizationService(self.db).add_organization(data.organization_name, owner_id=user.id)
        await self.db.commit()
        return user

    async def login(self, email: str, password: str, client: ClientInfo) -> TokenPair:
        user = await self.db.scalar(select(User).where(User.email == email.lower()))
        if user is None:
            burn_password_check(password)
            raise AuthenticationError("Invalid email or password")
        if not verify_password(password, user.password_hash) or not user.is_active:
            raise AuthenticationError("Invalid email or password")

        user.last_login_at = utcnow()
        tokens = self._issue_tokens(user.id, family_id=uuid.uuid4(), client=client)
        await self.db.commit()
        return tokens

    async def refresh(self, raw_refresh_token: str, client: ClientInfo) -> TokenPair:
        """Rotate a refresh token: revoke the presented one and issue a new pair."""
        now = utcnow()
        record = await self.db.scalar(
            select(RefreshToken)
            .where(RefreshToken.token_hash == hash_token(raw_refresh_token))
            .with_for_update()
        )
        if record is None:
            raise AuthenticationError("Invalid refresh token")

        if record.revoked_at is not None:
            # A rotated token was replayed: assume it was stolen and end the session.
            await self._revoke_family(record.family_id)
            await self.db.commit()
            raise AuthenticationError("Refresh token reuse detected; please log in again")

        if record.expires_at <= now:
            raise AuthenticationError("Refresh token has expired")

        user = await self.db.get(User, record.user_id)
        if user is None or not user.is_active:
            raise AuthenticationError("User not found or inactive")

        record.revoked_at = now
        tokens = self._issue_tokens(user.id, family_id=record.family_id, client=client)
        await self.db.commit()
        return tokens

    async def logout(self, raw_refresh_token: str) -> None:
        record = await self.db.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh_token))
        )
        if record is not None:
            await self._revoke_family(record.family_id)
            await self.db.commit()

    def _issue_tokens(self, user_id: uuid.UUID, *, family_id: uuid.UUID, client: ClientInfo) -> TokenPair:
        refresh_token = generate_refresh_token()
        self.db.add(
            RefreshToken(
                user_id=user_id,
                token_hash=hash_token(refresh_token),
                family_id=family_id,
                expires_at=utcnow() + timedelta(days=settings.refresh_token_expire_days),
                user_agent=(client.user_agent or "")[:500] or None,
                ip_address=client.ip_address,
            )
        )
        return TokenPair(access_token=create_access_token(user_id), refresh_token=refresh_token)

    async def _revoke_family(self, family_id: uuid.UUID) -> None:
        await self.db.execute(
            update(RefreshToken)
            .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
