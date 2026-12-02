import uuid

from fastapi import APIRouter, status

from app.core.deps import DbSession, OrgMembership, Pagination
from app.schemas.comment import CommentCreate, CommentRead
from app.schemas.common import Page
from app.services.comment_service import CommentService

router = APIRouter(prefix="/orgs/{org_id}", tags=["comments"])


@router.get("/tasks/{task_id}/comments", response_model=Page[CommentRead])
async def list_comments(task_id: uuid.UUID, membership: OrgMembership, db: DbSession, page: Pagination):
    items, total = await CommentService(db).list_for_task(membership, task_id, limit=page.limit, offset=page.offset)
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post("/tasks/{task_id}/comments", response_model=CommentRead, status_code=status.HTTP_201_CREATED)
async def create_comment(task_id: uuid.UUID, data: CommentCreate, membership: OrgMembership, db: DbSession):
    return await CommentService(db).create(membership, task_id, data)


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(comment_id: uuid.UUID, membership: OrgMembership, db: DbSession) -> None:
    await CommentService(db).delete(membership, comment_id)
