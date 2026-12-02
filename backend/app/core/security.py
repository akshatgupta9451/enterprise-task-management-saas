"""Password hashing, JWT access tokens and opaque refresh tokens."""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash

from app.core.config import settings
from app.core.exceptions import AuthenticationError

_password_hasher = PasswordHash.recommended()  # Argon2id

# Verified against when the email is unknown, so login timing doesn't reveal
# which emails are registered.
_DUMMY_HASH = _password_hasher.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return _password_hasher.verify(password, password_hash)


def burn_password_check(password: str) -> None:
    _password_hasher.verify(password, _DUMMY_HASH)


def create_access_token(user_id: uuid.UUID) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> uuid.UUID:
    """Validate an access token and return the user id it was issued for."""
    user_id, _ = decode_access_token_claims(token)
    return user_id


def decode_access_token_claims(token: str) -> tuple[uuid.UUID, datetime]:
    """Validate an access token; return its user id and expiry (for long-lived WebSockets)."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "iat", "sub", "type"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Access token has expired") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError("Invalid access token") from exc

    if payload["type"] != "access":
        raise AuthenticationError("Invalid token type")
    try:
        return uuid.UUID(payload["sub"]), datetime.fromtimestamp(payload["exp"], UTC)
    except ValueError as exc:
        raise AuthenticationError("Invalid access token") from exc


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(token: str) -> str:
    """Refresh tokens are stored hashed so a database leak can't be replayed."""
    return hashlib.sha256(token.encode()).hexdigest()
