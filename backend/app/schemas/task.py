import uuid
from datetime import date, datetime
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.models import TaskPriority, TaskStatus
from app.schemas.common import ORMModel, PatchModel

TaskTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class TaskSort(StrEnum):
    """`?sort=` values; a leading '-' means descending. Priority sorts none < low < ... < urgent."""

    POSITION = "position"
    DUE_DATE = "due_date"
    DUE_DATE_DESC = "-due_date"
    PRIORITY = "priority"
    PRIORITY_DESC = "-priority"
    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    UPDATED_AT_DESC = "-updated_at"


class TaskCreate(BaseModel):
    title: TaskTitle
    description: str | None = Field(default=None, max_length=50_000)
    status: TaskStatus = TaskStatus.TODO
    priority: TaskPriority = TaskPriority.NONE
    assignee_id: uuid.UUID | None = None
    parent_task_id: uuid.UUID | None = None
    due_date: date | None = None


class TaskUpdate(PatchModel):
    non_nullable = ("title", "status", "priority", "position")

    title: TaskTitle | None = None
    description: str | None = Field(default=None, max_length=50_000)
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assignee_id: uuid.UUID | None = None
    parent_task_id: uuid.UUID | None = None
    due_date: date | None = None
    position: float | None = Field(default=None, allow_inf_nan=False)


class TaskAssign(BaseModel):
    # Required so an empty body can't silently unassign; send null to unassign.
    assignee_id: uuid.UUID | None


class TaskStatusChange(BaseModel):
    status: TaskStatus


class TaskRead(ORMModel):
    id: uuid.UUID
    org_id: uuid.UUID
    project_id: uuid.UUID
    parent_task_id: uuid.UUID | None
    number: int
    title: str
    description: str | None
    status: TaskStatus
    priority: TaskPriority
    assignee_id: uuid.UUID | None
    reporter_id: uuid.UUID | None
    due_date: date | None
    completed_at: datetime | None
    position: float
    created_at: datetime
    updated_at: datetime
