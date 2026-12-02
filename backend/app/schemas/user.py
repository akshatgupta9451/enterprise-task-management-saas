import uuid
from datetime import datetime

from pydantic import EmailStr, Field

from app.schemas.common import ORMModel, PatchModel


class UserRead(ORMModel):
    id: uuid.UUID
    email: EmailStr
    full_name: str
    is_email_verified: bool
    created_at: datetime


class UserUpdate(PatchModel):
    non_nullable = ("full_name",)

    full_name: str | None = Field(default=None, min_length=1, max_length=200)
