import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import DbSession, OrgMembership, Pagination
from app.models import TaskPriority, TaskStatus
from app.schemas.common import Page
from app.schemas.task import (
    TaskAssign,
    TaskCreate,
    TaskRead,
    TaskSort,
    TaskStatusChange,
    TaskUpdate,
)
from app.services.task_service import TaskFilters, TaskService

# Permissions come from the caller's role on the task's project (see TaskService),
# so routes only resolve org membership.
router = APIRouter(prefix="/orgs/{org_id}", tags=["tasks"])


@router.get("/projects/{project_id}/tasks", response_model=Page[TaskRead])
async def list_tasks(
    project_id: uuid.UUID,
    membership: OrgMembership,
    db: DbSession,
    page: Pagination,
    task_status: Annotated[TaskStatus | None, Query(alias="status")] = None,
    priority: TaskPriority | None = None,
    assignee_id: uuid.UUID | None = None,
    parent_task_id: uuid.UUID | None = None,
    due_after: date | None = None,
    due_before: date | None = None,
    overdue: bool = False,
    q: Annotated[str | None, Query(min_length=1, max_length=200)] = None,
    sort: TaskSort = TaskSort.POSITION,
):
    filters = TaskFilters(
        status=task_status,
        priority=priority,
        assignee_id=assignee_id,
        parent_task_id=parent_task_id,
        due_after=due_after,
        due_before=due_before,
        overdue=overdue,
        q=q,
    )
    items, total = await TaskService(db).list_for_project(
        membership, project_id, filters, sort=sort, limit=page.limit, offset=page.offset
    )
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post(
    "/projects/{project_id}/tasks", response_model=TaskRead, status_code=status.HTTP_201_CREATED
)
async def create_task(project_id: uuid.UUID, data: TaskCreate, membership: OrgMembership, db: DbSession):
    return await TaskService(db).create(membership, project_id, data)


@router.get("/tasks/{task_id}", response_model=TaskRead)
async def get_task(task_id: uuid.UUID, membership: OrgMembership, db: DbSession):
    return await TaskService(db).get(membership, task_id)


@router.patch("/tasks/{task_id}", response_model=TaskRead)
async def update_task(task_id: uuid.UUID, data: TaskUpdate, membership: OrgMembership, db: DbSession):
    return await TaskService(db).update(membership, task_id, data)


@router.put("/tasks/{task_id}/assignee", response_model=TaskRead)
async def assign_task(task_id: uuid.UUID, data: TaskAssign, membership: OrgMembership, db: DbSession):
    """Set or clear (`null`) the assignee. Equivalent to PATCH with only `assignee_id`."""
    return await TaskService(db).update(membership, task_id, TaskUpdate(assignee_id=data.assignee_id))


@router.put("/tasks/{task_id}/status", response_model=TaskRead)
async def change_task_status(
    task_id: uuid.UUID, data: TaskStatusChange, membership: OrgMembership, db: DbSession
):
    """Move the task to a new status. Equivalent to PATCH with only `status`."""
    return await TaskService(db).update(membership, task_id, TaskUpdate(status=data.status))


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(task_id: uuid.UUID, membership: OrgMembership, db: DbSession) -> None:
    await TaskService(db).delete(membership, task_id)
