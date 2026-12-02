from enum import StrEnum


class OrgRole(StrEnum):
    OWNER = "owner"  # full control, including billing and deleting the org
    ADMIN = "admin"  # full access to every workspace and project in the org
    MEMBER = "member"  # access via workspace/project membership
    GUEST = "guest"  # access only to projects they are explicitly added to


class WorkspaceRole(StrEnum):
    ADMIN = "admin"  # manage workspace settings/members; full access to its projects
    MEMBER = "member"  # create projects; edit projects with workspace visibility
    VIEWER = "viewer"  # read-only access to projects with workspace visibility


class ProjectRole(StrEnum):
    ADMIN = "admin"  # manage project settings and members
    EDITOR = "editor"  # create and edit tasks and comments
    VIEWER = "viewer"  # read-only


class ProjectVisibility(StrEnum):
    WORKSPACE = "workspace"  # visible to all workspace members
    PRIVATE = "private"  # visible only to project members (and workspace/org admins)


class TaskStatus(StrEnum):
    TODO = "todo"
    IN_PROGRESS = "in_progress"
    IN_REVIEW = "in_review"
    DONE = "done"


class TaskPriority(StrEnum):
    NONE = "none"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    URGENT = "urgent"


class NotificationType(StrEnum):
    TASK_ASSIGNED = "task_assigned"
    TASK_STATUS_CHANGED = "task_status_changed"
    TASK_DUE_SOON = "task_due_soon"
    TASK_COMMENTED = "task_commented"
    MENTIONED = "mentioned"
    PROJECT_MEMBER_ADDED = "project_member_added"
    WORKSPACE_MEMBER_ADDED = "workspace_member_added"
