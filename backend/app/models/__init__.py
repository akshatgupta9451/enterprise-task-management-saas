"""Importing this package registers every table on Base.metadata (needed by Alembic)."""

from app.models.comment import Comment, CommentMention
from app.models.enums import (
    NotificationType,
    OrgRole,
    ProjectRole,
    ProjectVisibility,
    TaskPriority,
    TaskStatus,
    WorkspaceRole,
)
from app.models.notification import Notification
from app.models.organization import Organization, OrgMember
from app.models.project import Project, ProjectMember
from app.models.refresh_token import RefreshToken
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember

__all__ = [
    "Comment",
    "CommentMention",
    "Notification",
    "NotificationType",
    "OrgMember",
    "OrgRole",
    "Organization",
    "Project",
    "ProjectMember",
    "ProjectRole",
    "ProjectVisibility",
    "RefreshToken",
    "Task",
    "TaskPriority",
    "TaskStatus",
    "User",
    "Workspace",
    "WorkspaceMember",
    "WorkspaceRole",
]
