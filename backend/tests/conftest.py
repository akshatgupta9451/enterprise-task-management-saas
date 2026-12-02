"""Test harness.

Tests run against a real Postgres database (the schema uses Postgres enums, JSONB and
NOTIFY), created fresh and migrated with Alembic once per run, then emptied after every
test. The app is driven in-process through httpx's ASGI transport.

The test database is `<your DATABASE_URL database>_test`, or TEST_DATABASE_URL if set.
"""

import asyncio
import os
import subprocess
import sys
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path

import asyncpg
import pytest
from sqlalchemy.engine import make_url

from app.core.config import settings


def _test_database_url() -> str:
    if explicit := os.environ.get("TEST_DATABASE_URL"):
        return explicit
    url = make_url(settings.database_url)
    return url.set(database=f"{url.database}_test").render_as_string(hide_password=False)


TEST_DATABASE_URL = _test_database_url()
_TEST_DB_NAME = make_url(TEST_DATABASE_URL).database or ""
# Every table is truncated after each test: refuse to run against anything not clearly a test DB.
if "test" not in _TEST_DB_NAME:
    raise RuntimeError(f"Refusing to run tests against database {_TEST_DB_NAME!r}: its name must contain 'test'.")

# Point the app at the test database BEFORE app.database is imported (the engine is built at import).
settings.database_url = TEST_DATABASE_URL
# Pin production behaviour regardless of the developer's .env (which may relax it for local HTTP).
settings.refresh_cookie_secure = True
settings.refresh_cookie_samesite = "lax"
settings.ai_requests_per_minute = 10_000

import httpx  # noqa: E402
from pwdlib import PasswordHash  # noqa: E402
from pwdlib.hashers.argon2 import Argon2Hasher  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core import security  # noqa: E402

# Production Argon2 settings cost ~200ms per hash by design; tests create many users, so use
# the cheapest valid parameters. Same algorithm and code path, just fast.
security._password_hasher = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8, parallelism=1),))
security._DUMMY_HASH = security._password_hasher.hash("dummy-password-for-timing")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import OrgMember, OrgRole, ProjectMember, ProjectRole, WorkspaceMember, WorkspaceRole  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parent.parent
PASSWORD = "correct-horse-battery"


# ── Database lifecycle ────────────────────────────────────────────────────────


async def _recreate_database() -> None:
    url = make_url(TEST_DATABASE_URL)
    conn = await asyncpg.connect(
        user=url.username, password=url.password, host=url.host, port=url.port or 5432, database="postgres"
    )
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{url.database}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session", autouse=True)
def database() -> None:
    """Fresh database per run, built by the real migrations (so they're tested too)."""
    asyncio.run(_recreate_database())
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env={**os.environ, "DATABASE_URL": TEST_DATABASE_URL},
        check=True,
        capture_output=True,
    )


_TABLES = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)


@pytest.fixture(autouse=True)
async def _clean_tables() -> AsyncIterator[None]:
    yield
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {_TABLES} RESTART IDENTITY CASCADE"))


# ── HTTP client ───────────────────────────────────────────────────────────────


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    # https so the Secure refresh cookie is stored and sent like in a browser.
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="https://test/api/v1") as c:
        yield c


# ── Accounts and memberships ──────────────────────────────────────────────────


@dataclass
class Account:
    id: str
    email: str
    name: str
    token: str
    org_id: str  # the organization created at registration (they own it)
    cookies: httpx.Cookies = field(repr=False, default_factory=httpx.Cookies)

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


RegisterFn = Callable[..., Awaitable[Account]]


@pytest.fixture
def register(client: httpx.AsyncClient) -> RegisterFn:
    """Register + log in a new user (who owns a fresh organization)."""

    async def _register(name: str = "Test User", email: str | None = None, org: str = "Acme") -> Account:
        email = email or f"{uuid.uuid4().hex[:10]}@example.com"
        r = await client.post(
            "/auth/register", json={"email": email, "password": PASSWORD, "full_name": name, "organization_name": org}
        )
        assert r.status_code == 201, r.text
        user_id = r.json()["id"]
        r = await client.post("/auth/login", json={"email": email, "password": PASSWORD})
        assert r.status_code == 200, r.text
        cookies = httpx.Cookies(r.cookies)
        token = r.json()["access_token"]
        orgs = (await client.get("/orgs", headers={"Authorization": f"Bearer {token}"})).json()
        return Account(id=user_id, email=email, name=name, token=token, org_id=orgs[0]["id"], cookies=cookies)

    return _register


async def add_org_member(org_id: str, user_id: str, role: OrgRole) -> None:
    async with SessionLocal() as db:
        db.add(OrgMember(org_id=uuid.UUID(org_id), user_id=uuid.UUID(user_id), role=role))
        await db.commit()


async def add_workspace_member(org_id: str, workspace_id: str, user_id: str, role: WorkspaceRole) -> None:
    async with SessionLocal() as db:
        db.add(
            WorkspaceMember(
                workspace_id=uuid.UUID(workspace_id), user_id=uuid.UUID(user_id), org_id=uuid.UUID(org_id), role=role
            )
        )
        await db.commit()


async def add_project_member(org_id: str, project_id: str, user_id: str, role: ProjectRole) -> None:
    async with SessionLocal() as db:
        db.add(
            ProjectMember(
                project_id=uuid.UUID(project_id), user_id=uuid.UUID(user_id), org_id=uuid.UUID(org_id), role=role
            )
        )
        await db.commit()


# ── Common setup ──────────────────────────────────────────────────────────────


@dataclass
class Org:
    owner: Account
    org_id: str
    workspace_id: str

    def path(self, suffix: str = "") -> str:
        return f"/orgs/{self.org_id}{suffix}"


@pytest.fixture
async def org(client: httpx.AsyncClient, register: RegisterFn) -> Org:
    owner = await register("Olivia Owner", org="Acme")
    workspaces = (await client.get(f"/orgs/{owner.org_id}/workspaces", headers=owner.headers)).json()
    return Org(owner=owner, org_id=owner.org_id, workspace_id=workspaces[0]["id"])


async def create_project(
    client: httpx.AsyncClient, org: Org, as_: Account | None = None, *, key: str = "WEB", visibility: str = "workspace"
) -> dict:
    r = await client.post(
        org.path("/projects"),
        json={"workspace_id": org.workspace_id, "key": key, "name": f"Project {key}", "visibility": visibility},
        headers=(as_ or org.owner).headers,
    )
    assert r.status_code == 201, r.text
    return r.json()


async def create_task(client: httpx.AsyncClient, org: Org, project_id: str, as_: Account | None = None, **fields) -> dict:
    r = await client.post(
        org.path(f"/projects/{project_id}/tasks"),
        json={"title": "A task", **fields},
        headers=(as_ or org.owner).headers,
    )
    assert r.status_code == 201, r.text
    return r.json()
