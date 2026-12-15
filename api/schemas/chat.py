from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, PrivateAttr


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    thread_id: str | None = None
    mode: Literal["chat", "deep_research"] = "chat"
    document_ids: list[UUID] = Field(default_factory=list, max_length=5)
    # Resolved from owned uploads, never trusted from client metadata.
    _submitted_attachments: list[dict] = PrivateAttr(default_factory=list)


class ResearchApprovalRequest(BaseModel):
    thread_id: str
    approved: bool
    plan: dict[str, Any] | None = None


class ResearchSteeringRequest(BaseModel):
    thread_id: str
    run_id: str
    question: str = Field(min_length=1, max_length=2000)


class ToolCall(BaseModel):
    """Represents a tool that was called"""

    tool_name: str
    description: str = ""
    timestamp: float | None = None


class ChatResponse(BaseModel):
    answer: str
    thread_id: str
