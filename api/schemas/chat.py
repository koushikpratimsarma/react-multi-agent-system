from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any, Literal

class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    thread_id: Optional[str] = None
    mode: Literal["chat", "deep_research"] = "chat"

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
    timestamp: Optional[float] = None

class ChatResponse(BaseModel):
    answer: str
    thread_id: str
   