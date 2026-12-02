from fastapi import APIRouter

from app.core.deps import DbSession, OrgMembership
from app.schemas.ai import TaskDraft, TaskDraftRequest
from app.services.ai_service import AIService

router = APIRouter(prefix="/orgs/{org_id}/ai", tags=["ai"])


@router.post("/task-draft", response_model=TaskDraft)
async def draft_task(data: TaskDraftRequest, membership: OrgMembership, db: DbSession):
    """Draft a task from a plain-language request, e.g. "Create a marketing website task
    for next Friday". Returns title, description, priority and deadline for the user to
    review; it does not create the task (use POST .../tasks for that).

    Errors: 429 when rate-limited (see `Retry-After`), 503 when the assistant isn't
    configured or is unavailable, 422/400 for invalid input or a declined request.
    """
    return await AIService(db).draft_task(membership, data)
