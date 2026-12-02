import uuid
from enum import IntEnum
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import DbSession, OrgMembership
from app.schemas.analytics import AnalyticsReport
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/orgs/{org_id}/analytics", tags=["analytics"])


class RangeDays(IntEnum):
    # An int enum (not Literal[7, 30, 90]): query strings arrive as "7", which Literal rejects.
    WEEK = 7
    MONTH = 30
    QUARTER = 90


@router.get("", response_model=AnalyticsReport)
async def get_analytics(
    membership: OrgMembership,
    db: DbSession,
    days: RangeDays = RangeDays.MONTH,
    tz: Annotated[str, Query(max_length=64, description="IANA time zone for day buckets")] = "UTC",
    project_id: uuid.UUID | None = None,
):
    """Completed/pending work, team productivity and project completion.

    Covers only the projects the caller can see (archived projects excluded).
    """
    return await AnalyticsService(db).report(membership, days=int(days), tz=tz, project_id=project_id)
