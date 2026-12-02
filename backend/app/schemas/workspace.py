import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models import WorkspaceRole
from app.schemas.common import ORMModel


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)


class WorkspaceRead(ORMModel):
    id: uuid.UUID
    org_id: uuid.UUID
    name: str
    slug: str
    description: str | None
    created_at: datetime
    updated_at: datetime


class WorkspaceWithRole(WorkspaceRead):
    # None when access comes from an org-wide role (owner/admin) rather than membership.
    role: WorkspaceRole | None
