import uuid
from datetime import date

from pydantic import BaseModel


class AnalyticsSummary(BaseModel):
    total: int
    completed: int  # status done, all time
    pending: int  # not done
    overdue: int  # pending and past due
    completion_rate: float  # completed / total, 0–1
    completed_in_range: int
    completed_previous: int  # same-length period just before the range
    created_in_range: int
    created_previous: int
    avg_cycle_days: float | None  # created -> done, for tasks completed in the range
    on_time_rate: float | None  # of tasks completed in range that had a due date, share done by it


class DayPoint(BaseModel):
    date: date
    created: int
    completed: int
    pending: int  # open at the end of that day


class CountBucket(BaseModel):
    key: str
    count: int


class MemberStats(BaseModel):
    user_id: uuid.UUID | None  # None = unassigned
    name: str
    completed_in_range: int
    pending: int
    overdue: int
    avg_cycle_days: float | None
    on_time_rate: float | None


class ProjectStats(BaseModel):
    project_id: uuid.UUID
    key: str
    name: str
    total: int
    completed: int
    pending: int
    overdue: int
    completion_rate: float
    completed_in_range: int


class AnalyticsReport(BaseModel):
    start: date
    end: date
    timezone: str
    summary: AnalyticsSummary
    daily: list[DayPoint]
    pending_by_status: list[CountBucket]
    pending_by_age: list[CountBucket]  # days since created: 0-7, 8-30, 31-90, 90+
    team: list[MemberStats]
    projects: list[ProjectStats]
