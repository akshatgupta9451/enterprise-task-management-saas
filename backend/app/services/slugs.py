import re
import secrets

from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute


def slugify(name: str, fallback: str = "item") -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or fallback


async def unique_slug(
    db: AsyncSession,
    column: InstrumentedAttribute[str],
    name: str,
    *scope: ColumnElement[bool],
    fallback: str = "item",
) -> str:
    """Slug for `name` that is unique in `column` (optionally within `scope` filters)."""
    base = slugify(name, fallback)
    slug = base
    while await db.scalar(select(column).where(column == slug, *scope).limit(1)):
        slug = f"{base}-{secrets.token_hex(3)}"
    return slug
