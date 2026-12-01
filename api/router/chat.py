
"""Chat routes."""
import json
from fastapi import APIRouter, Depends, Request

from fastapi import HTTPException, status
from fastapi.responses import StreamingResponse

from typing import Any
from langgraph.types import Command
from agents.deep_research.workflow import create_deep_research_workflow
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from api.schemas.chat import ChatRequest, ChatResponse, ResearchApprovalRequest
from api.service.chat import (
    create_chat_response,
    create_chat_stream,
    prepare_chat_context,
)
from db.database import POSTGRES_URI, verify_conversation_owner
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

@router.post("/deep-research/approve")
async def approve_deep_research(
    request: ResearchApprovalRequest,
    current_user: UserOut = Depends(get_current_user),
):
    # 1. Verify conversation ownership.
    is_owner = await verify_conversation_owner(
        thread_id=request.thread_id,
        user_id=current_user.id,
    )

    if not is_owner:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    # 2. Validate the approval request.
    if request.approved and request.plan is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A research plan is required for approval.",
        )

    # 3. Derive workflow thread ID on the server.
    deep_thread_id = f"{request.thread_id}_deep_research"

    resume_data: dict[str, Any] = {
        "approved": request.approved,
    }

    if request.approved:
        resume_data["plan"] = request.plan

    async def approval_stream():

        yield (
            f"data: {json.dumps({
                'type': 'deep_research_started',
                'data': {'approved': request.approved},
            })}\n\n"
        )

        try:
            async with AsyncPostgresSaver.from_conn_string(
                POSTGRES_URI
            ) as checkpointer:

                await checkpointer.setup()

                workflow = create_deep_research_workflow(
                    checkpointer
                )

                config = {
                    "configurable": {
                        "thread_id": deep_thread_id,
                    }
                }

                async for chunk in workflow.astream(
                    Command(resume=resume_data),
                    config=config,
                    stream_mode=["updates", "custom"],
                    version="v2",
                ):
                    chunk_type = chunk.get("type")
                    chunk_data = chunk.get("data")

                    if chunk_type == "updates":
                        event = {
                            "type": "deep_research_update",
                            "data": chunk_data,
                        }

                    elif chunk_type == "custom":
                        event = {
                            "type": "deep_research_progress",
                            "data": chunk_data,
                        }

                    else:
                        continue

                    yield (
                        f"data: {json.dumps(event, default=str)}\n\n"
                    )

                # Read the final persisted workflow state.
                final_state = await workflow.aget_state(config)
                values = final_state.values

                completion_event = {
                    "type": "deep_research_complete",
                    "data": {
                        "status": values.get("status"),
                        "research_findings": values.get(
                            "research_findings", []
                        ),
                        "final_report": values.get("final_report"),
                    },
                }

                yield (
                    f"data: {json.dumps(completion_event, default=str)}\n\n"
                )

        except Exception as exc:
            print(f"[DEEP RESEARCH APPROVAL ERROR] {exc}")

            error_event = {
                "type": "error",
                "data": {
                    "message": "Deep Research execution failed."
                },
            }

            yield (
                f"data: {json.dumps(error_event)}\n\n"
            )

    return StreamingResponse(
        approval_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )