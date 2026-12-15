
"""Chat routes."""
import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Request

from fastapi import HTTPException, status
from fastapi.responses import StreamingResponse
from langchain_core.runnables import RunnableConfig
from typing import Any
from langgraph.types import Command
from agents.deep_research.workflow import create_deep_research_workflow
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from api.schemas.chat import ChatRequest, ChatResponse, ResearchApprovalRequest, ResearchSteeringRequest
from agents.deep_research.run_queue import start_run, add_question, finish_run, request_cancellation, run_phase
from agents.deep_research.cancellation import controlled_stream
from pydantic import BaseModel
import asyncio
from agents.deep_research.planner import ResearchPlan
from pydantic import ValidationError
from api.service.chat import (
    create_chat_response,
    create_chat_stream,
    prepare_chat_context,
)
from db.database import POSTGRES_URI, verify_conversation_owner, async_save_message
from auth.dependencies import get_current_user
from auth.schemas import UserOut

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def chat(
    request: ChatRequest,
    http_request: Request,
    current_user: UserOut = Depends(get_current_user),
) -> ChatResponse:
    return await create_chat_response(
        request,
        user_id=current_user.id,
        user_name=current_user.username,
        base_url=str(http_request.base_url).rstrip("/"),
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

@router.post("/deep-research/steer")
async def steer_deep_research(request: ResearchSteeringRequest, current_user: UserOut = Depends(get_current_user)):
    if not await verify_conversation_owner(thread_id=request.thread_id, user_id=current_user.id):
        raise HTTPException(status_code=404, detail="Conversation not found.")
    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="Enter a research question.")
    try:
        return await add_question(request.thread_id, request.run_id, question)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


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

    if request.approved:
        try:
            request.plan = ResearchPlan.model_validate(request.plan).model_dump()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail="Invalid research plan.") from exc

    # 3. Derive workflow thread ID on the server.
    deep_thread_id = f"{request.thread_id}_deep_research"

    resume_data: dict[str, Any] = {
        "approved": request.approved,
    }

    if request.approved:
        resume_data["plan"] = request.plan

    try:
        run_id = await start_run(request.thread_id, len(request.plan["research_questions"]), require_approval=True) if request.approved else None
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    async def approval_stream():
        activity_events = []
        retrieved_sources = []

        yield (
            f"data: {json.dumps({
                'type': 'deep_research_started',
                'data': {'approved': request.approved, 'run_id': run_id},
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

                config: RunnableConfig = {
                    "configurable": {
                        "thread_id": deep_thread_id,
                        "run_id": run_id,
                        "user_id": current_user.id,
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
                        if isinstance(chunk_data, dict):
                            chunk_data = {**chunk_data, "occurred_at": datetime.now(timezone.utc).isoformat()}
                        if isinstance(chunk_data, dict) and chunk_data.get("event") not in ("report_token", "research_question_token"):
                            activity_events.append(chunk_data)
                            source_event = chunk_data.get("data")
                            if chunk_data.get("event") == "agent_progress" and isinstance(source_event, dict) and source_event.get("event_type") == "source":
                                url = source_event.get("source", {}).get("url")
                                if url and not any(item.get("source", {}).get("url") == url for item in retrieved_sources):
                                    retrieved_sources.append(source_event)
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

                if values.get("status") == "completed" and values.get("final_report"):
                    await async_save_message(
                        thread_id=request.thread_id,
                        user_id=current_user.id,
                        role="assistant",
                        content=values["final_report"],
                        agent_name="deep_research_report",
                        activity=activity_events,
                        sources=retrieved_sources,
                    )
                if run_id:
                    await finish_run(run_id, "completed" if values.get("status") == "completed" else "failed")
                yield (
                    f"data: {json.dumps(completion_event, default=str)}\n\n"
                )

        except BaseException as exc:
            if run_id:
                await finish_run(run_id, "failed")
            if not isinstance(exc, Exception):
                raise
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
        controlled_stream(approval_stream(), run_id) if run_id else approval_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )
class ResearchCancelRequest(BaseModel):
    thread_id: str


@router.post("/deep-research/cancel")
async def cancel_deep_research(request: ResearchCancelRequest, current_user: UserOut = Depends(get_current_user)):
    if not await verify_conversation_owner(thread_id=request.thread_id, user_id=current_user.id):
        raise HTTPException(status_code=404, detail="Conversation not found.")
    run_ids = await request_cancellation(request.thread_id)
    deadline = asyncio.get_running_loop().time() + 5
    while run_ids:
        phases = await asyncio.gather(*(run_phase(run_id) for run_id in run_ids))
        if all(phase not in ("cancel_requested", "planning", "researching", "synthesizing") for phase in phases):
            break
        if asyncio.get_running_loop().time() >= deadline:
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=202, content={"status": "cancelling"})
        await asyncio.sleep(0.1)
    return {"status": "cancelled"}
