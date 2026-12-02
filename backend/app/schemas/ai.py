import uuid
from datetime import date
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.models import TaskPriority


class TaskDraftRequest(BaseModel):
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)] = Field(
        examples=["Create a marketing website task for next Friday"]
    )
    # IANA zone of the user, so "next Friday" means their Friday.
    timezone: str = Field(default="UTC", max_length=64)
    # Draft into this project; otherwise the assistant may suggest one the caller can see.
    project_id: uuid.UUID | None = None


class TaskDraft(BaseModel):
    """A suggested task for the user to review; nothing has been created yet."""

    title: str
    description: str | None
    priority: TaskPriority
    due_date: date | None
    project_id: uuid.UUID | None
    # How the request was interpreted (e.g. which date "next Friday" became), shown to the user.
    assumptions: list[str]
