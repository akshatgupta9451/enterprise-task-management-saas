import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column
from app.models.enums import ProjectRole, ProjectVisibility

if TYPE_CHECKING:
    from app.models.task import Task
    from app.models.user import User
    from app.models.workspace import Workspace


class Project(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "projects"
    __table_args__ = (UniqueConstraint("org_id", "key"),)

    org_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    key: Mapped[str] = mapped_column(String(10))  # e.g. "ENG" -> tasks ENG-1, ENG-2
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    visibility: Mapped[ProjectVisibility] = mapped_column(
        enum_column(ProjectVisibility, "project_visibility"),
        default=ProjectVisibility.WORKSPACE,
        server_default=ProjectVisibility.WORKSPACE.value,
    )
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    task_seq: Mapped[int] = mapped_column(default=0, server_default="0")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    workspace: Mapped["Workspace"] = relationship(back_populates="projects", lazy="raise")
    owner: Mapped["User | None"] = relationship(foreign_keys=[owner_id], lazy="raise")
    members: Mapped[list["ProjectMember"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", passive_deletes=True, lazy="raise"
    )
    tasks: Mapped[list["Task"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", passive_deletes=True, lazy="raise"
    )


class ProjectMember(TimestampMixin, Base):
    """Explicit project role. Needed for private projects and for org guests;
    workspace members get implicit access to projects with workspace visibility."""

    __tablename__ = "project_members"
    __table_args__ = (
        ForeignKeyConstraint(
            ["org_id", "user_id"], ["org_members.org_id", "org_members.user_id"], ondelete="CASCADE"
        ),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    org_id: Mapped[uuid.UUID] = mapped_column(index=True)
    role: Mapped[ProjectRole] = mapped_column(enum_column(ProjectRole, "project_role"))

    project: Mapped[Project] = relationship(back_populates="members", lazy="raise")
    user: Mapped["User"] = relationship(back_populates="project_memberships", lazy="raise")
