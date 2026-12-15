"""Public document metadata; original bytes and embeddings stay server-side."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel


class DocumentOut(BaseModel):
    id: UUID
    filename: str
    media_type: str
    size: int
    status: Literal["processing", "ready", "failed"]
    error: str | None = None
    pages: int | None = None
