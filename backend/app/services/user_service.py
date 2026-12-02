from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.schemas.user import UserUpdate


class UserService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def update_profile(self, user: User, data: UserUpdate) -> User:
        changes = data.model_dump(exclude_unset=True)
        if "full_name" in changes:
            user.full_name = changes["full_name"].strip()
        await self.db.commit()
        return user
