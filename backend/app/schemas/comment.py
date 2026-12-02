import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.schemas.common import ORMModel

CommentBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10_000)]


class CommentCreate(BaseModel):
    body: CommentBody
    parent_comment_id: uuid.UUID | None = None


class CommentAuthor(ORMModel):
    id: uuid.UUID
    full_name: str


class CommentRead(ORMModel):
    id: uuid.UUID
    task_id: uuid.UUID
    parent_comment_id: uuid.UUID | None
    body: str
    # None once the author's account is deleted.
    author: CommentAuthor | None
    created_at: datetime
    edited_at: datetime | None
