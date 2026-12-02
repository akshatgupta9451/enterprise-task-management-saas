"""Registration, login, access tokens, refresh-token rotation and logout."""

from datetime import UTC, datetime, timedelta

import httpx
import jwt
import pytest
from sqlalchemy import update

from app.core.config import settings
from app.database import SessionLocal
from app.models import User

from .conftest import PASSWORD, RegisterFn

REFRESH_COOKIE = "refresh_token"


def _cookie_domain(client: httpx.AsyncClient) -> str:
    # The domain the jar recorded: cookielib files dotless hosts like "test" under "test.local".
    return next(c.domain for c in client.cookies.jar if c.name == REFRESH_COOKIE)


def _use_refresh_cookie(client: httpx.AsyncClient, value: str, domain: str) -> None:
    """Present exactly this refresh token (replacing, not adding to, the jar's cookie)."""
    client.cookies.clear()
    client.cookies.set(REFRESH_COOKIE, value, domain=domain, path="/api/v1/auth")


def _problem(r: httpx.Response) -> dict:
    assert r.headers["content-type"].startswith("application/problem+json")
    return r.json()


# ── Registration ──────────────────────────────────────────────────────────────


async def test_register_creates_user_and_owned_organization(client: httpx.AsyncClient):
    r = await client.post(
        "/auth/register",
        json={"email": "Ada@Example.com", "password": PASSWORD, "full_name": "  Ada Lovelace ", "organization_name": "Analytical"},
    )
    assert r.status_code == 201
    body = r.json()
    assert body["email"] == "ada@example.com"  # stored lowercase
    assert body["full_name"] == "Ada Lovelace"
    assert "password" not in str(body).lower()  # no hash or password leaks back

    token = (await client.post("/auth/login", json={"email": "ada@example.com", "password": PASSWORD})).json()["access_token"]
    orgs = (await client.get("/orgs", headers={"Authorization": f"Bearer {token}"})).json()
    assert [(o["name"], o["role"]) for o in orgs] == [("Analytical", "owner")]


async def test_register_duplicate_email_is_conflict_case_insensitively(client: httpx.AsyncClient, register: RegisterFn):
    await register(email="dup@example.com")
    r = await client.post(
        "/auth/register",
        json={"email": "DUP@example.com", "password": PASSWORD, "full_name": "Again", "organization_name": "X"},
    )
    assert r.status_code == 409
    assert _problem(r)["type"] == "conflict"


@pytest.mark.parametrize(
    "payload, field",
    [
        ({"email": "not-an-email", "password": PASSWORD, "full_name": "A", "organization_name": "O"}, "email"),
        ({"email": "a@example.com", "password": "short", "full_name": "A", "organization_name": "O"}, "password"),
        ({"email": "a@example.com", "password": PASSWORD, "full_name": "", "organization_name": "O"}, "full_name"),
        ({"email": "a@example.com", "password": PASSWORD, "full_name": "A"}, "organization_name"),
    ],
)
async def test_register_validation_errors_name_the_field(client: httpx.AsyncClient, payload: dict, field: str):
    r = await client.post("/auth/register", json=payload)
    assert r.status_code == 422
    body = _problem(r)
    assert body["type"] == "validation_error"
    assert any(e["loc"][-1] == field for e in body["errors"])


# ── Login ─────────────────────────────────────────────────────────────────────


async def test_login_returns_access_token_and_sets_httponly_refresh_cookie(client: httpx.AsyncClient, register: RegisterFn):
    acct = await register(email="login@example.com")
    r = await client.post("/auth/login", json={"email": "LOGIN@example.com", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["expires_in"] == settings.access_token_expire_minutes * 60
    assert "refresh_token" not in body  # only ever in the cookie

    cookie = r.headers["set-cookie"]
    assert cookie.startswith(f"{REFRESH_COOKIE}=")
    assert "HttpOnly" in cookie and "Path=/api/v1/auth" in cookie and "Secure" in cookie

    me = await client.get("/users/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200 and me.json()["id"] == acct.id


async def test_login_failures_are_indistinguishable(client: httpx.AsyncClient, register: RegisterFn):
    await register(email="real@example.com")
    wrong_password = await client.post("/auth/login", json={"email": "real@example.com", "password": "nope-nope-nope"})
    unknown_email = await client.post("/auth/login", json={"email": "ghost@example.com", "password": PASSWORD})
    assert wrong_password.status_code == unknown_email.status_code == 401
    # Same message either way, so login can't be used to discover registered emails.
    assert _problem(wrong_password)["detail"] == _problem(unknown_email)["detail"] == "Invalid email or password"


async def test_deactivated_user_cannot_log_in_or_use_existing_token(client: httpx.AsyncClient, register: RegisterFn):
    acct = await register(email="gone@example.com")
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.email == "gone@example.com").values(is_active=False))
        await db.commit()
    assert (await client.post("/auth/login", json={"email": "gone@example.com", "password": PASSWORD})).status_code == 401
    assert (await client.get("/users/me", headers=acct.headers)).status_code == 401


# ── Access tokens ─────────────────────────────────────────────────────────────


async def test_protected_route_without_token_is_401_with_challenge(client: httpx.AsyncClient):
    r = await client.get("/users/me")
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize(
    "make_token",
    [
        pytest.param(lambda uid: "garbage", id="malformed"),
        pytest.param(
            lambda uid: jwt.encode(
                {"sub": uid, "type": "access", "iat": datetime.now(UTC), "exp": datetime.now(UTC) + timedelta(minutes=5)},
                "a-different-secret-that-is-long-enough-123",
                algorithm="HS256",
            ),
            id="wrong-signature",
        ),
        pytest.param(
            lambda uid: jwt.encode(
                {"sub": uid, "type": "access", "iat": datetime.now(UTC) - timedelta(hours=1), "exp": datetime.now(UTC) - timedelta(minutes=1)},
                settings.jwt_secret_key,
                algorithm=settings.jwt_algorithm,
            ),
            id="expired",
        ),
        pytest.param(
            lambda uid: jwt.encode(
                {"sub": uid, "type": "refresh", "iat": datetime.now(UTC), "exp": datetime.now(UTC) + timedelta(minutes=5)},
                settings.jwt_secret_key,
                algorithm=settings.jwt_algorithm,
            ),
            id="wrong-type",
        ),
    ],
)
async def test_invalid_access_tokens_are_rejected(client: httpx.AsyncClient, register: RegisterFn, make_token):
    acct = await register()
    r = await client.get("/users/me", headers={"Authorization": f"Bearer {make_token(acct.id)}"})
    assert r.status_code == 401


# ── Refresh rotation and logout ───────────────────────────────────────────────


async def test_refresh_rotates_the_cookie_and_issues_a_working_token(client: httpx.AsyncClient, register: RegisterFn):
    await register()
    first = client.cookies.get(REFRESH_COOKIE)
    r = await client.post("/auth/refresh")
    assert r.status_code == 200
    second = client.cookies.get(REFRESH_COOKIE)
    assert second and second != first
    me = await client.get("/users/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})
    assert me.status_code == 200


async def test_replayed_refresh_token_revokes_the_whole_session(client: httpx.AsyncClient, register: RegisterFn):
    await register()
    domain = _cookie_domain(client)
    stolen = client.cookies.get(REFRESH_COOKIE)
    assert (await client.post("/auth/refresh")).status_code == 200  # legitimate rotation
    current = client.cookies.get(REFRESH_COOKIE)

    _use_refresh_cookie(client, stolen, domain)
    replay = await client.post("/auth/refresh")
    assert replay.status_code == 401
    assert "reuse" in _problem(replay)["detail"].lower()

    # The legitimate holder's newer token is now dead too: the session family was revoked.
    _use_refresh_cookie(client, current, domain)
    assert (await client.post("/auth/refresh")).status_code == 401


async def test_refresh_without_cookie_is_401(client: httpx.AsyncClient):
    assert (await client.post("/auth/refresh")).status_code == 401


async def test_logout_revokes_refresh_and_clears_cookie(client: httpx.AsyncClient, register: RegisterFn):
    await register()
    domain = _cookie_domain(client)
    token = client.cookies.get(REFRESH_COOKIE)
    r = await client.post("/auth/logout")
    assert r.status_code == 204
    assert 'refresh_token=""' in r.headers["set-cookie"] or "Max-Age=0" in r.headers["set-cookie"]

    _use_refresh_cookie(client, token, domain)
    assert (await client.post("/auth/refresh")).status_code == 401


async def test_logout_is_idempotent_without_a_cookie(client: httpx.AsyncClient):
    assert (await client.post("/auth/logout")).status_code == 204


# ── Profile ───────────────────────────────────────────────────────────────────


async def test_update_profile_name(client: httpx.AsyncClient, register: RegisterFn):
    acct = await register(name="Old Name")
    r = await client.patch("/users/me", json={"full_name": "New Name"}, headers=acct.headers)
    assert r.status_code == 200 and r.json()["full_name"] == "New Name"
    assert (await client.patch("/users/me", json={"full_name": None}, headers=acct.headers)).status_code == 422
