import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.models import NotificationType
from app.schemas.common import ORMModel, Page


class NotificationRead(ORMModel):
    id: uuid.UUID
    org_id: uuid.UUID
    type: NotificationType
    actor_id: uuid.UUID | None
    project_id: uuid.UUID | None
    task_id: uuid.UUID | None
    comment_id: uuid.UUID | None
    # Render-ready snapshot taken when the event happened: task_key, task_title, actor_name,
    # plus old_status/new_status or comment_excerpt depending on the type.
    data: dict[str, Any]
    read_at: datetime | None
    created_at: datetime


class NotificationPage(Page[NotificationRead]):
    unread_count: int


class NotificationUpdate(BaseModel):
    read: bool


class UnreadCount(BaseModel):
    unread_count: int
