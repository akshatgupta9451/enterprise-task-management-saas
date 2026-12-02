import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models import ProjectVisibility
from app.schemas.common import ORMModel, PatchModel

PROJECT_KEY_PATTERN = r"^[A-Z][A-Z0-9]{1,9}$"


class ProjectCreate(BaseModel):
    workspace_id: uuid.UUID
    key: str = Field(pattern=PROJECT_KEY_PATTERN, examples=["ENG"])
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)
    visibility: ProjectVisibility = ProjectVisibility.WORKSPACE


class ProjectUpdate(PatchModel):
    non_nullable = ("name", "visibility")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)
    visibility: ProjectVisibility | None = None
    archived: bool | None = None


class ProjectRead(ORMModel):
    id: uuid.UUID
    org_id: uuid.UUID
    workspace_id: uuid.UUID
    key: str
    name: str
    description: str | None
    visibility: ProjectVisibility
    owner_id: uuid.UUID | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
