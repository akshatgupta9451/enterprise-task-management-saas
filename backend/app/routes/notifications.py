import uuid

from fastapi import APIRouter, status

from app.core.deps import DbSession, OrgMembership, Pagination
from app.schemas.notification import NotificationPage, NotificationRead, NotificationUpdate
from app.services.notification_service import NotificationService

router = APIRouter(prefix="/orgs/{org_id}/notifications", tags=["notifications"])


@router.get("", response_model=NotificationPage)
async def list_notifications(membership: OrgMembership, db: DbSession, page: Pagination, unread_only: bool = False):
    """The caller's notifications in this organization, newest first."""
    items, total, unread = await NotificationService(db).list_for_user(
        membership.org_id, membership.user_id, unread_only=unread_only, limit=page.limit, offset=page.offset
    )
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset, "unread_count": unread}


@router.patch("/{notification_id}", response_model=NotificationRead)
async def update_notification(
    notification_id: uuid.UUID, data: NotificationUpdate, membership: OrgMembership, db: DbSession
):
    """Mark one notification read (`{"read": true}`) or unread again."""
    return await NotificationService(db).set_read(membership.org_id, membership.user_id, notification_id, data.read)


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def mark_all_read(membership: OrgMembership, db: DbSession) -> None:
    await NotificationService(db).mark_all_read(membership.org_id, membership.user_id)
