"""Org analytics, aggregated in SQL over the projects the caller can see.

Every figure is computed from one filtered task set (visible, non-archived projects,
not deleted, optionally one project), so the numbers in different charts always agree.
Days are bucketed in the viewer's time zone.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import Date, and_, case, cast, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, NotFoundError
from app.models import OrgMember, Project, Task, TaskStatus, User
from app.schemas.analytics import (
    AnalyticsReport,
    AnalyticsSummary,
    CountBucket,
    DayPoint,
    MemberStats,
    ProjectStats,
)
from app.services.project_access import visible_project_ids

ALLOWED_DAYS = (7, 30, 90)
AGE_BUCKETS = (("0-7", 0, 7), ("8-30", 8, 30), ("31-90", 31, 90), ("90+", 91, None))


def _ratio(part: int | None, whole: int | None) -> float | None:
    return round(part / whole, 4) if whole else None


class AnalyticsService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def report(
        self, membership: OrgMember, *, days: int, tz: str, project_id: uuid.UUID | None = None
    ) -> AnalyticsReport:
        if days not in ALLOWED_DAYS:
            raise BadRequestError(f"'days' must be one of {', '.join(map(str, ALLOWED_DAYS))}")
        try:
            zone = ZoneInfo(tz)
        except (ZoneInfoNotFoundError, ValueError):
            raise BadRequestError(f"Unknown time zone '{tz}'") from None

        visible = visible_project_ids(membership.org_id, membership.user_id, membership.role, include_archived=False)
        scope = [Task.org_id == membership.org_id, Task.deleted_at.is_(None), Task.project_id.in_(visible)]
        if project_id is not None:
            if not await self.db.scalar(select(literal(True)).where(project_id == visible.subquery().c.id)):
                raise NotFoundError("Project not found")  # same answer as "doesn't exist"
            scope.append(Task.project_id == project_id)

        # Range boundaries are local midnights, converted to instants for comparisons.
        today = datetime.now(zone).date()
        start = today - timedelta(days=days - 1)
        prev_start = start - timedelta(days=days)
        start_ts = datetime.combine(start, time.min, zone).astimezone(UTC)
        prev_ts = datetime.combine(prev_start, time.min, zone).astimezone(UTC)

        done = Task.status == TaskStatus.DONE
        pending = Task.status != TaskStatus.DONE
        overdue = and_(pending, Task.due_date < today)
        completed_in = Task.completed_at >= start_ts
        cycle_days = func.extract("epoch", Task.completed_at - Task.created_at) / 86_400
        local_day = lambda col: cast(func.timezone(tz, col), Date)  # noqa: E731
        on_time = and_(completed_in, Task.due_date.is_not(None), local_day(Task.completed_at) <= Task.due_date)
        with_due = and_(completed_in, Task.due_date.is_not(None))

        # ── Summary ─────────────────────────────────────────────────────────────
        row = (
            await self.db.execute(
                select(
                    func.count(),
                    func.count().filter(done),
                    func.count().filter(pending),
                    func.count().filter(overdue),
                    func.count().filter(completed_in),
                    func.count().filter(Task.completed_at >= prev_ts, Task.completed_at < start_ts),
                    func.count().filter(Task.created_at >= start_ts),
                    func.count().filter(Task.created_at >= prev_ts, Task.created_at < start_ts),
                    func.avg(cycle_days).filter(completed_in),
                    func.count().filter(on_time),
                    func.count().filter(with_due),
                    # Open at the start of the range: the baseline for the pending-over-time series.
                    func.count().filter(
                        Task.created_at < start_ts, (Task.completed_at.is_(None)) | (Task.completed_at >= start_ts)
                    ),
                ).where(*scope)
            )
        ).one()
        (total, completed, pending_n, overdue_n, comp_in, comp_prev, created_in, created_prev,
         avg_cycle, on_time_n, with_due_n, baseline) = row  # fmt: skip

        summary = AnalyticsSummary(
            total=total,
            completed=completed,
            pending=pending_n,
            overdue=overdue_n,
            completion_rate=_ratio(completed, total) or 0.0,
            completed_in_range=comp_in,
            completed_previous=comp_prev,
            created_in_range=created_in,
            created_previous=created_prev,
            avg_cycle_days=round(float(avg_cycle), 2) if avg_cycle is not None else None,
            on_time_rate=_ratio(on_time_n, with_due_n),
        )

        # ── Daily created / completed, and pending at each day's end ─────────────
        async def per_day(col) -> dict[date, int]:  # type: ignore[no-untyped-def]
            day = local_day(col).label("day")
            rows = await self.db.execute(select(day, func.count()).where(*scope, col >= start_ts).group_by(day))
            return {d: n for d, n in rows.all()}

        created_by_day, completed_by_day = await per_day(Task.created_at), await per_day(Task.completed_at)
        daily: list[DayPoint] = []
        open_now = baseline
        for i in range(days):
            d = start + timedelta(days=i)
            c, k = created_by_day.get(d, 0), completed_by_day.get(d, 0)
            open_now += c - k
            daily.append(DayPoint(date=d, created=c, completed=k, pending=open_now))

        # ── Pending breakdowns ───────────────────────────────────────────────────
        status_rows = await self.db.execute(
            select(Task.status, func.count()).where(*scope, pending).group_by(Task.status)
        )
        by_status = {s: n for s, n in status_rows.all()}
        pending_by_status = [
            CountBucket(key=s.value, count=by_status.get(s, 0)) for s in TaskStatus if s != TaskStatus.DONE
        ]

        age = func.extract("day", func.now() - Task.created_at)
        age_bucket = case(
            *[(age <= hi, label) for label, _, hi in AGE_BUCKETS if hi is not None], else_=AGE_BUCKETS[-1][0]
        ).label("bucket")
        age_rows = await self.db.execute(select(age_bucket, func.count()).where(*scope, pending).group_by(age_bucket))
        by_age = {b: n for b, n in age_rows.all()}
        pending_by_age = [CountBucket(key=label, count=by_age.get(label, 0)) for label, _, _ in AGE_BUCKETS]

        # ── Team (assignees of visible tasks only, so nothing leaks from hidden projects) ──
        team_rows = await self.db.execute(
            select(
                Task.assignee_id,
                User.full_name,
                func.count().filter(completed_in),
                func.count().filter(pending),
                func.count().filter(overdue),
                func.avg(cycle_days).filter(completed_in),
                func.count().filter(on_time),
                func.count().filter(with_due),
            )
            .outerjoin(User, User.id == Task.assignee_id)
            .where(*scope)
            .group_by(Task.assignee_id, User.full_name)
        )
        team = [
            MemberStats(
                user_id=uid,
                name=name or "Unassigned",
                completed_in_range=c,
                pending=p,
                overdue=o,
                avg_cycle_days=round(float(a), 2) if a is not None else None,
                on_time_rate=_ratio(ot, wd),
            )
            for uid, name, c, p, o, a, ot, wd in team_rows.all()
        ]
        # Most productive first; the "Unassigned" row last.
        team.sort(key=lambda m: (m.user_id is None, -m.completed_in_range, -m.pending, m.name))

        # ── Projects ─────────────────────────────────────────────────────────────
        project_rows = await self.db.execute(
            select(
                Project.id,
                Project.key,
                Project.name,
                func.count(),
                func.count().filter(done),
                func.count().filter(pending),
                func.count().filter(overdue),
                func.count().filter(completed_in),
            )
            .join(Project, Project.id == Task.project_id)
            .where(*scope)
            .group_by(Project.id, Project.key, Project.name)
        )
        projects = [
            ProjectStats(
                project_id=pid,
                key=key,
                name=name,
                total=t,
                completed=d,
                pending=p,
                overdue=o,
                completion_rate=_ratio(d, t) or 0.0,
                completed_in_range=c,
            )
            for pid, key, name, t, d, p, o, c in project_rows.all()
        ]
        projects.sort(key=lambda p: (-p.completion_rate, -p.total, p.name))

        return AnalyticsReport(
            start=start,
            end=today,
            timezone=tz,
            summary=summary,
            daily=daily,
            pending_by_status=pending_by_status,
            pending_by_age=pending_by_age,
            team=team,
            projects=projects,
        )
