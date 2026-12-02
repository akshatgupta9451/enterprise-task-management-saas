from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, String, false, true
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.notification import Notification
    from app.models.organization import OrgMember
    from app.models.project import ProjectMember
    from app.models.task import Task
    from app.models.workspace import WorkspaceMember


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)  # stored lowercase
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(default=True, server_default=true())
    is_email_verified: Mapped[bool] = mapped_column(default=False, server_default=false())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # All relationships use lazy="raise": load them explicitly (selectinload/joinedload),
    # since implicit lazy loading isn't possible under asyncio.
    org_memberships: Mapped[list["OrgMember"]] = relationship(
        back_populates="user", passive_deletes=True, lazy="raise"
    )
    workspace_memberships: Mapped[list["WorkspaceMember"]] = relationship(
        back_populates="user", passive_deletes=True, lazy="raise"
    )
    project_memberships: Mapped[list["ProjectMember"]] = relationship(
        back_populates="user", passive_deletes=True, lazy="raise"
    )
    assigned_tasks: Mapped[list["Task"]] = relationship(
        back_populates="assignee", foreign_keys="Task.assignee_id", passive_deletes=True, lazy="raise"
    )
    notifications: Mapped[list["Notification"]] = relationship(
        back_populates="recipient",
        foreign_keys="Notification.recipient_id",
        passive_deletes=True,
        lazy="raise",
    )
