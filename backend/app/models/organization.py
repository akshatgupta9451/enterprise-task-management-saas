import uuid
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column
from app.models.enums import OrgRole

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.workspace import Workspace


class Organization(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A tenant. Every tenant-scoped row carries this organization's id."""

    __tablename__ = "organizations"

    name: Mapped[str] = mapped_column(String(200))
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)

    members: Mapped[list["OrgMember"]] = relationship(
        back_populates="organization", cascade="all, delete-orphan", passive_deletes=True, lazy="raise"
    )
    workspaces: Mapped[list["Workspace"]] = relationship(
        back_populates="organization", cascade="all, delete-orphan", passive_deletes=True, lazy="raise"
    )


class OrgMember(TimestampMixin, Base):
    """Org-level role. Workspace and project memberships reference this row, so
    removing someone from the org cascades away all of their access."""

    __tablename__ = "org_members"

    org_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[OrgRole] = mapped_column(enum_column(OrgRole, "org_role"))

    organization: Mapped[Organization] = relationship(back_populates="members", lazy="raise")
    user: Mapped["User"] = relationship(back_populates="org_memberships", lazy="raise")
