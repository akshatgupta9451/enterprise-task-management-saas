"""Notifications: stored rows plus a realtime push to the recipient's open WebSockets.

Pushes go through Postgres NOTIFY on the same transaction as the rows, so a push is
delivered only if (and when) the change it describes commits, and every API process
hears it (see app/realtime.py) without extra infrastructure.
"""

import json
import logging
import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.database import utcnow
from app.models import Notification, NotificationType, OrgMember, Project, Task, User
from app.schemas.notification import NotificationRead
from app.services.project_access import project_role

logger = logging.getLogger(__name__)

CHANNEL = "taskflow_notifications"
# Postgres caps NOTIFY payloads at 8000 bytes; above this, clients are told to refetch instead.
_MAX_PAYLOAD = 7_500


class NotificationService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def notify(
        self,
        *,
        type_: NotificationType,
        recipients: Iterable[uuid.UUID | None],
        actor: User | None,
        project: Project,
        task: Task,
        comment_id: uuid.UUID | None = None,
        extra: dict[str, Any] | None = None,
    ) -> list[Notification]:
        """Stage notifications and their pushes in the caller's transaction (no commit).

        The actor is never notified about their own action, and recipients who can no
        longer see the project are skipped, so a notification never leaks task details.
        """
        actor_id = actor.id if actor else None
        data = {
            "task_key": f"{project.key}-{task.number}",
            "task_title": task.title,
            "actor_name": actor.full_name if actor else None,
            **(extra or {}),
        }
        created: list[Notification] = []
        for recipient_id in dict.fromkeys(r for r in recipients if r is not None and r != actor_id):
            if not await self._can_see(project, recipient_id):
                continue
            notification = Notification(
                org_id=project.org_id,
                recipient_id=recipient_id,
                actor_id=actor_id,
                type=type_,
                project_id=project.id,
                task_id=task.id,
                comment_id=comment_id,
                data=data,
            )
            self.db.add(notification)
            created.append(notification)

        if created:
            await self.db.flush()  # assigns ids/timestamps for the payload
            for n in created:
                await self._publish(
                    n.recipient_id,
                    {"type": "notification", "notification": NotificationRead.model_validate(n).model_dump(mode="json")},
                )
        return created

    async def list_for_user(
        self, org_id: uuid.UUID, user_id: uuid.UUID, *, unread_only: bool, limit: int, offset: int
    ) -> tuple[list[Notification], int, int]:
        """Newest first. Returns (page, total matching, unread count)."""
        mine = select(Notification).where(Notification.org_id == org_id, Notification.recipient_id == user_id)
        filtered = mine.where(Notification.read_at.is_(None)) if unread_only else mine
        total = await self.db.scalar(select(func.count()).select_from(filtered.subquery())) or 0
        items = await self.db.scalars(
            filtered.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit).offset(offset)
        )
        return list(items), total, await self.unread_count(org_id, user_id)

    async def unread_count(self, org_id: uuid.UUID, user_id: uuid.UUID) -> int:
        return (
            await self.db.scalar(
                select(func.count()).where(
                    Notification.org_id == org_id,
                    Notification.recipient_id == user_id,
                    Notification.read_at.is_(None),
                )
            )
            or 0
        )

    async def set_read(self, org_id: uuid.UUID, user_id: uuid.UUID, notification_id: uuid.UUID, read: bool) -> Notification:
        notification = await self.db.scalar(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.org_id == org_id,
                Notification.recipient_id == user_id,
            )
        )
        if notification is None:
            raise NotFoundError("Notification not found")
        if (notification.read_at is not None) != read:
            notification.read_at = utcnow() if read else None
            await self.db.flush()
            await self._publish_read_state(org_id, user_id, ids=[notification.id], read=read)
        await self.db.commit()
        return notification

    async def mark_all_read(self, org_id: uuid.UUID, user_id: uuid.UUID) -> None:
        result = await self.db.execute(
            update(Notification)
            .where(
                Notification.org_id == org_id,
                Notification.recipient_id == user_id,
                Notification.read_at.is_(None),
            )
            .values(read_at=utcnow())
        )
        if result.rowcount:  # type: ignore[attr-defined]
            await self._publish_read_state(org_id, user_id, ids=None, read=True)
        await self.db.commit()

    async def _publish_read_state(
        self, org_id: uuid.UUID, user_id: uuid.UUID, *, ids: list[uuid.UUID] | None, read: bool
    ) -> None:
        """Keep the user's other tabs and devices in sync."""
        await self._publish(
            user_id,
            {
                "type": "read_state",
                "org_id": str(org_id),
                "ids": [str(i) for i in ids] if ids is not None else None,  # None = all
                "read": read,
                "unread_count": await self.unread_count(org_id, user_id),
            },
        )

    async def _can_see(self, project: Project, user_id: uuid.UUID) -> bool:
        member = await self.db.get(OrgMember, (project.org_id, user_id))
        return member is not None and await project_role(self.db, project, user_id, member.role) is not None

    async def _publish(self, user_id: uuid.UUID, event: dict[str, Any]) -> None:
        payload = json.dumps({"user_id": str(user_id), "event": event}, separators=(",", ":"))
        if len(payload.encode()) > _MAX_PAYLOAD:
            logger.warning("Realtime payload too large (%d bytes); sending refetch hint", len(payload))
            payload = json.dumps({"user_id": str(user_id), "event": {"type": "resync"}})
        await self.db.execute(select(func.pg_notify(CHANNEL, payload)))
