
"""Chat routes."""

from fastapi import APIRouter, Depends, Request
import asyncio
from fastapi.responses import StreamingResponse

from api.schemas.chat import ChatRequest, ChatResponse
from api.service.chat import (
    create_chat_response,
    create_chat_stream,
    prepare_chat_context,
)
from auth.dependencies import get_current_user
from auth.schemas import UserOut

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def chat(
    request: ChatRequest,
    current_user: UserOut = Depends(get_current_user),
) -> ChatResponse:
    return await create_chat_response(
        request,
        user_id=current_user.id,
        user_name=current_user.username,
    )


@router.post("/chat/stream")
async def chat_stream(
    request: ChatRequest,
    http_request: Request,
    current_user: UserOut = Depends(get_current_user),
):
    # Verify ownership before starting the streaming response.
    thread_id, previous_messages = await prepare_chat_context(
        request,
        user_id=current_user.id,
    )

    return StreamingResponse(
        create_chat_stream(
            request,
            user_id=current_user.id,
            user_name=current_user.username,
            thread_id=thread_id,
            previous_messages=previous_messages,
            http_request=http_request,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )
