from fastapi import APIRouter

from app.routes import ai, analytics, auth, comments, notifications, organizations, projects, realtime, tasks, users, workspaces

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(organizations.router)
api_router.include_router(workspaces.router)
api_router.include_router(projects.router)
api_router.include_router(tasks.router)
api_router.include_router(comments.router)
api_router.include_router(notifications.router)
api_router.include_router(realtime.router)
api_router.include_router(analytics.router)
api_router.include_router(ai.router)
