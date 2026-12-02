import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import BadRequestError, NotFoundError, PermissionDeniedError
from app.database import utcnow
from app.models import Comment, NotificationType, OrgMember, ProjectRole, User
from app.schemas.comment import CommentCreate
from app.services.notification_service import NotificationService
from app.services.project_access import project_role
from app.services.task_service import TaskService

EXCERPT_LENGTH = 140


class CommentService:
    """Comments follow task permissions: readers can read them, editors can write them."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.tasks = TaskService(db)
        self.notifications = NotificationService(db)

    async def list_for_task(
        self, membership: OrgMember, task_id: uuid.UUID, *, limit: int, offset: int
    ) -> tuple[list[Comment], int]:
        """Oldest first, like a conversation."""
        await self.tasks.get_with_project(membership, task_id, write=False)
        stmt = select(Comment).where(Comment.task_id == task_id, Comment.deleted_at.is_(None))
        total = await self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = await self.db.scalars(
            stmt.options(selectinload(Comment.author))
            .order_by(Comment.created_at, Comment.id)
            .limit(limit)
            .offset(offset)
        )
        return list(items), total

    async def create(self, membership: OrgMember, task_id: uuid.UUID, data: CommentCreate) -> Comment:
        task, project = await self.tasks.get_with_project(membership, task_id, write=True)
        if data.parent_comment_id is not None:
            parent = await self.db.scalar(
                select(Comment.id).where(
                    Comment.id == data.parent_comment_id, Comment.task_id == task.id, Comment.deleted_at.is_(None)
                )
            )
            if parent is None:
                raise BadRequestError("Parent comment must be an existing comment on the same task")

        author = await self.db.get(User, membership.user_id)
        comment = Comment(
            org_id=task.org_id,
            task_id=task.id,
            author_id=membership.user_id,
            parent_comment_id=data.parent_comment_id,
            body=data.body,
        )
        self.db.add(comment)
        await self.db.flush()

        # Everyone involved in the task hears about it: owner, reporter, earlier commenters.
        earlier_commenters = await self.db.scalars(
            select(Comment.author_id)
            .where(Comment.task_id == task.id, Comment.id != comment.id, Comment.deleted_at.is_(None))
            .distinct()
        )
        excerpt = data.body if len(data.body) <= EXCERPT_LENGTH else data.body[: EXCERPT_LENGTH - 1].rstrip() + "…"
        await self.notifications.notify(
            type_=NotificationType.TASK_COMMENTED,
            recipients=[task.assignee_id, task.reporter_id, *earlier_commenters],
            actor=author,
            project=project,
            task=task,
            comment_id=comment.id,
            extra={"comment_excerpt": excerpt},
        )
        await self.db.commit()
        comment.author = author  # for the response; avoids a lazy load
        return comment

    async def delete(self, membership: OrgMember, comment_id: uuid.UUID) -> None:
        """Authors delete their own comments; project admins can delete any."""
        comment = await self.db.scalar(
            select(Comment).where(
                Comment.id == comment_id, Comment.org_id == membership.org_id, Comment.deleted_at.is_(None)
            )
        )
        if comment is None:
            raise NotFoundError("Comment not found")
        try:
            _, project = await self.tasks.get_with_project(membership, comment.task_id, write=True)
        except NotFoundError:
            raise NotFoundError("Comment not found") from None
        if comment.author_id != membership.user_id:
            role = await project_role(self.db, project, membership.user_id, membership.role)
            if role != ProjectRole.ADMIN:
                raise PermissionDeniedError("You can only delete your own comments")
        comment.deleted_at = utcnow()
        await self.db.commit()
