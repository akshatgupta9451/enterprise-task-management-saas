import uuid
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, NotFoundError, PermissionDeniedError
from app.database import utcnow
from app.models import (
    NotificationType,
    OrgMember,
    Project,
    ProjectRole,
    Task,
    TaskPriority,
    TaskStatus,
    User,
)
from app.schemas.task import TaskCreate, TaskSort, TaskUpdate
from app.services.notification_service import NotificationService
from app.services.project_access import project_role
from app.services.project_service import ProjectService

_ORDER_BY = {
    TaskSort.POSITION: (Task.position.asc(),),
    TaskSort.DUE_DATE: (Task.due_date.asc().nulls_last(),),
    TaskSort.DUE_DATE_DESC: (Task.due_date.desc().nulls_last(),),
    TaskSort.PRIORITY: (Task.priority.asc(),),
    TaskSort.PRIORITY_DESC: (Task.priority.desc(),),
    TaskSort.CREATED_AT: (Task.created_at.asc(),),
    TaskSort.CREATED_AT_DESC: (Task.created_at.desc(),),
    TaskSort.UPDATED_AT_DESC: (Task.updated_at.desc(),),
}


@dataclass(frozen=True)
class TaskFilters:
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assignee_id: uuid.UUID | None = None
    parent_task_id: uuid.UUID | None = None
    due_after: date | None = None  # inclusive
    due_before: date | None = None  # inclusive
    overdue: bool = False  # past due and not done
    q: str | None = None  # case-insensitive title search


class TaskService:
    """Task operations, scoped to the caller's org membership and project role.

    Readers need any role on the task's project; writers need editor or admin.
    Projects (and their tasks) the caller can't see are reported as 404.
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.projects = ProjectService(db)
        self.notifications = NotificationService(db)

    async def list_for_project(
        self,
        membership: OrgMember,
        project_id: uuid.UUID,
        filters: TaskFilters,
        *,
        sort: TaskSort,
        limit: int,
        offset: int,
    ) -> tuple[list[Task], int]:
        await self._project_for(membership, project_id, write=False)
        if filters.due_after and filters.due_before and filters.due_after > filters.due_before:
            raise BadRequestError("'due_after' must not be later than 'due_before'")

        stmt = select(Task).where(
            Task.org_id == membership.org_id, Task.project_id == project_id, Task.deleted_at.is_(None)
        )
        if filters.status is not None:
            stmt = stmt.where(Task.status == filters.status)
        if filters.priority is not None:
            stmt = stmt.where(Task.priority == filters.priority)
        if filters.assignee_id is not None:
            stmt = stmt.where(Task.assignee_id == filters.assignee_id)
        if filters.parent_task_id is not None:
            stmt = stmt.where(Task.parent_task_id == filters.parent_task_id)
        if filters.due_after is not None:
            stmt = stmt.where(Task.due_date >= filters.due_after)
        if filters.due_before is not None:
            stmt = stmt.where(Task.due_date <= filters.due_before)
        if filters.overdue:
            stmt = stmt.where(Task.due_date < func.current_date(), Task.status != TaskStatus.DONE)
        if filters.q:
            escaped = filters.q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            stmt = stmt.where(Task.title.ilike(f"%{escaped}%", escape="\\"))

        total = await self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        # Trailing created_at/id keep pagination stable when the sort key ties.
        items = await self.db.scalars(
            stmt.order_by(*_ORDER_BY[sort], Task.created_at, Task.id).limit(limit).offset(offset)
        )
        return list(items), total

    async def get(self, membership: OrgMember, task_id: uuid.UUID) -> Task:
        task, _ = await self.get_with_project(membership, task_id, write=False)
        return task

    async def create(self, membership: OrgMember, project_id: uuid.UUID, data: TaskCreate) -> Task:
        # Lock the project row so concurrent creates get distinct sequence numbers.
        project = await self._project_for(membership, project_id, write=True, for_update=True)
        if data.assignee_id is not None:
            await self._ensure_assignable(project, data.assignee_id)
        if data.parent_task_id is not None:
            await self._ensure_parent(project_id, data.parent_task_id)

        project.task_seq += 1
        task = Task(
            org_id=project.org_id,
            project_id=project_id,
            number=project.task_seq,
            reporter_id=membership.user_id,
            position=float(project.task_seq),
            completed_at=utcnow() if data.status == TaskStatus.DONE else None,
            **data.model_dump(),
        )
        self.db.add(task)
        await self.db.flush()
        await self.notifications.notify(
            type_=NotificationType.TASK_ASSIGNED,
            recipients=[task.assignee_id],
            actor=await self._actor(membership),
            project=project,
            task=task,
        )
        await self.db.commit()
        return task

    async def update(self, membership: OrgMember, task_id: uuid.UUID, data: TaskUpdate) -> Task:
        task, project = await self.get_with_project(membership, task_id, write=True)
        changes = data.model_dump(exclude_unset=True)
        old_status, old_assignee_id = task.status, task.assignee_id

        if changes.get("assignee_id") is not None:
            await self._ensure_assignable(project, changes["assignee_id"])
        if changes.get("parent_task_id") is not None:
            await self._ensure_parent(task.project_id, changes["parent_task_id"], child_id=task.id)
        if "status" in changes:
            if changes["status"] == TaskStatus.DONE and task.status != TaskStatus.DONE:
                task.completed_at = utcnow()
            elif changes["status"] != TaskStatus.DONE:
                task.completed_at = None

        for field, value in changes.items():
            setattr(task, field, value)

        actor = await self._actor(membership)
        if task.assignee_id != old_assignee_id:
            await self.notifications.notify(
                type_=NotificationType.TASK_ASSIGNED, recipients=[task.assignee_id], actor=actor, project=project, task=task
            )
        if task.status != old_status:
            await self.notifications.notify(
                type_=NotificationType.TASK_STATUS_CHANGED,
                recipients=[task.assignee_id, task.reporter_id],
                actor=actor,
                project=project,
                task=task,
                extra={"old_status": old_status.value, "new_status": task.status.value},
            )
        await self.db.commit()
        return task

    async def delete(self, membership: OrgMember, task_id: uuid.UUID) -> None:
        """Soft-delete the task together with all of its subtasks."""
        task, _ = await self.get_with_project(membership, task_id, write=True)
        subtree = select(Task.id).where(Task.id == task.id).cte("subtree", recursive=True)
        subtree = subtree.union(select(Task.id).join(subtree, Task.parent_task_id == subtree.c.id))
        await self.db.execute(
            update(Task)
            .where(Task.id.in_(select(subtree.c.id)), Task.deleted_at.is_(None))
            .values(deleted_at=utcnow())
        )
        await self.db.commit()

    async def _project_for(
        self, membership: OrgMember, project_id: uuid.UUID, *, write: bool, for_update: bool = False
    ) -> Project:
        project = await self.projects.get(membership.org_id, project_id, for_update=for_update)
        role = await project_role(self.db, project, membership.user_id, membership.role)
        if role is None:
            raise NotFoundError("Project not found")
        if write:
            if role == ProjectRole.VIEWER:
                raise PermissionDeniedError("You have read-only access to this project")
            if project.archived_at is not None:
                raise BadRequestError("Tasks in an archived project cannot be changed")
        return project

    async def get_with_project(
        self, membership: OrgMember, task_id: uuid.UUID, *, write: bool
    ) -> tuple[Task, Project]:
        """The task and its project, enforcing the caller's project role (404 if hidden)."""
        task = await self.db.scalar(
            select(Task).where(
                Task.id == task_id, Task.org_id == membership.org_id, Task.deleted_at.is_(None)
            )
        )
        if task is None:
            raise NotFoundError("Task not found")
        try:
            project = await self._project_for(membership, task.project_id, write=write)
        except NotFoundError:
            raise NotFoundError("Task not found") from None
        return task, project

    async def _ensure_assignable(self, project: Project, user_id: uuid.UUID) -> None:
        member = await self.db.get(OrgMember, (project.org_id, user_id))
        if member is None or await project_role(self.db, project, user_id, member.role) is None:
            raise BadRequestError("Assignee must have access to this project")

    async def _ensure_parent(
        self, project_id: uuid.UUID, parent_id: uuid.UUID, *, child_id: uuid.UUID | None = None
    ) -> None:
        parent = await self.db.scalar(
            select(Task.id).where(
                Task.id == parent_id, Task.project_id == project_id, Task.deleted_at.is_(None)
            )
        )
        if parent is None:
            raise BadRequestError("Parent task must be an existing task in the same project")
        if child_id is None:
            return
        # Walk up from the new parent; reaching the child would create a cycle.
        ancestors = select(Task.id, Task.parent_task_id).where(Task.id == parent_id).cte(
            "ancestors", recursive=True
        )
        ancestors = ancestors.union(
            select(Task.id, Task.parent_task_id).join(ancestors, Task.id == ancestors.c.parent_task_id)
        )
        if await self.db.scalar(select(ancestors.c.id).where(ancestors.c.id == child_id)) is not None:
            raise BadRequestError("A task cannot be moved under itself or one of its subtasks")

    async def _actor(self, membership: OrgMember) -> User | None:
        # Already in the session's identity map from authentication, so no extra query.
        return await self.db.get(User, membership.user_id)
