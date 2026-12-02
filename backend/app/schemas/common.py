from typing import ClassVar, Generic, Self, TypeVar

from pydantic import BaseModel, ConfigDict, model_validator

T = TypeVar("T")


class ORMModel(BaseModel):
    """Response model that can be built directly from a SQLAlchemy instance."""

    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


class PatchModel(BaseModel):
    """Partial-update payload.

    Omitted fields are left unchanged (use `model_dump(exclude_unset=True)`);
    an explicit null clears a field, except for those listed in `non_nullable`.
    """

    non_nullable: ClassVar[tuple[str, ...]] = ()

    @model_validator(mode="after")
    def _reject_nulls(self) -> Self:
        for name in self.non_nullable:
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"'{name}' cannot be null")
        return self
