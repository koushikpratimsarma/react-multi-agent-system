
"""Chat orchestration service."""

import json
import logging
from contextlib import aclosing
from uuid import uuid4
from datetime import datetime, timezone
from fastapi import Request
import asyncio
from langchain_core.runnables import RunnableConfig
from fastapi import HTTPException, status
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from agents.deep_research.workflow import create_deep_research_workflow
from agents.supervisor_agent import (
    ask_supervisor_agent,
    create_supervisor_agent,
    stream_supervisor_agent,
)
from api.schemas.chat import ChatRequest, ChatResponse
from config import POSTGRES_URI
from documents.context import attach_to_conversation, include_previews
from api.service.chat_context import conversation_messages
from db.database import (
    async_save_message,
    create_conversation,
    get_messages,
    verify_conversation_owner,
)


PLAN_GENERATION_TIMEOUT_SECONDS = 30


def encode_stream_event(event: dict) -> str:
    """Encode an SSE event with server-side event timing for the UI trace."""
    occurred_at = event.get("occurred_at") or datetime.now(timezone.utc).isoformat()
    payload = {**event, "occurred_at": occurred_at}
    if isinstance(payload.get("data"), dict):
        payload["data"] = {
            **payload["data"],
            "occurred_at": payload["data"].get("occurred_at", occurred_at),
        }
    return f"data: {json.dumps(payload, default=str)}\n\n"


async def prepare_chat_context(
    request: ChatRequest,
    user_id: int,
):
    """Create a new conversation or verify ownership of an existing one."""

    is_new_conversation = not request.thread_id
    thread_id = request.thread_id or str(uuid4())

    if is_new_conversation:
        await create_conversation(
            thread_id=thread_id,
            user_id=user_id,
            title=request.message[:60] or "New Chat",
        )
        previous_messages = []

    else:
        is_owner = await verify_conversation_owner(
            thread_id=thread_id,
            user_id=user_id,
        )

        if not is_owner:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Conversation not found.",
            )

        previous_messages = await get_messages(
            thread_id=thread_id,
            user_id=user_id,
        )

    await attach_to_conversation(request, user_id, thread_id)
    return thread_id, previous_messages


async def create_chat_response(
    request: ChatRequest,
    user_id: int,
    user_name: str,
    base_url: str = "",
) -> ChatResponse:

    thread_id, previous_messages = await prepare_chat_context(
        request,
        user_id,
    )

    document_ids = [str(value) for value in getattr(request, "document_ids", [])]
    messages = conversation_messages(previous_messages, request.message)
    if document_ids:
        messages = await include_previews(messages, user_id, document_ids)

    async with AsyncPostgresSaver.from_conn_string(
        POSTGRES_URI
    ) as checkpointer:

        await checkpointer.setup()

        supervisor_agent = create_supervisor_agent(
            False,  # History comes from the DB; do not inherit an older execution checkpoint.
            user_name=user_name,
        )

        await async_save_message(
            thread_id=thread_id,
            user_id=user_id,
            role="user",
            content=request.message,
            agent_name=None,
            attachments=getattr(request, "_submitted_attachments", []),
        )

        answer = await ask_supervisor_agent(
            supervisor_agent,
            messages,
            thread_id,
            **({"document_scope": {"user_id": user_id, "document_ids": document_ids,
                                  "document_base_url": base_url}} if document_ids else {}),
        )

        await async_save_message(
            thread_id=thread_id,
            user_id=user_id,
            role="assistant",
            content=answer,
            agent_name="supervisor_agent",
        )

    return ChatResponse(
        answer=answer,
        thread_id=thread_id,
    )


async def _create_chat_stream(
    request: ChatRequest,
    user_id: int,
    user_name: str,
    thread_id: str,
    previous_messages: list[dict],
    http_request: Request,
    completion: dict | None = None,
):

    document_ids = [str(value) for value in getattr(request, "document_ids", [])]
    messages = conversation_messages(previous_messages, request.message)
    if document_ids:
        messages = await include_previews(messages, user_id, document_ids)

    yield (
        f"data: {json.dumps({'type': 'thread_id', 'data': thread_id})}\n\n"
    )

    yield encode_stream_event({"type": "status", "data": "Preparing conversation"})

    async with AsyncPostgresSaver.from_conn_string(
        POSTGRES_URI
    ) as checkpointer:

        await checkpointer.setup()
        await async_save_message(
            thread_id=thread_id,
            user_id=user_id,
            role="user",
            content=request.message,
            agent_name=None,
            attachments=getattr(request, "_submitted_attachments", []),
        )
        # DEEP RESEARCH EXECUTION
        if request.mode == "deep_research":
            deep_research_workflow = create_deep_research_workflow(checkpointer)
            deep_thread_id = f"{thread_id}_deep_research"

            workflow_config: RunnableConfig = {
                "configurable": {
                    "thread_id": deep_thread_id,
                    "user_id": user_id,
                }
            }

            try:
                async with asyncio.timeout(PLAN_GENERATION_TIMEOUT_SECONDS):
                    async with aclosing(deep_research_workflow.astream(
                        {
                            "query": request.message,
                            "document_ids": document_ids,
                            "document_base_url": str(http_request.base_url).rstrip("/") if document_ids and http_request else "",
                            "messages": messages,
                            "response": None,
                            "error": None,
                            "plan": None,
                            "approved_plan": None,
                            "research_findings": [],
                            "final_report": None,
                            "status": "pending",
                        },
                        config=workflow_config,
                        stream_mode=["updates", "custom"],
                        version="v2",
                    )) as plan_stream:
                        async for chunk in plan_stream:
                            if chunk.get("type") == "custom":
                                yield encode_stream_event({
                                    "type": "deep_research_progress",
                                    "data": chunk.get("data"),
                                })
                    final_state = await deep_research_workflow.aget_state(workflow_config)
            except TimeoutError:
                error_message = "Creating the research plan took too long. Please try again or switch to Chat for a direct answer."
            except Exception:
                logging.getLogger(__name__).exception("Research planning failed")
                error_message = "Could not create the research plan. Please try again or switch to Chat for a direct answer."
            else:
                error_message = None
            if error_message:
                if completion is not None:
                    completion["phase"] = "failed"
                yield encode_stream_event({
                    "type": "deep_research_progress",
                    "data": {"event": "planning_failed", "message": error_message, "status": "error"},
                })
                yield encode_stream_event({"type": "error", "data": {"message": error_message}})
                return

            if final_state.values.get("status") == "failed":
                if completion is not None:
                    completion["phase"] = "failed"
                yield encode_stream_event({
                    "type": "error",
                    "data": {"message": final_state.values.get("error") or "Research planning failed. Please try again."},
                })
                return

            if final_state.values.get("status") == "responded":
                response = final_state.values.get("response")
                if not isinstance(response, str) or not response.strip():
                    raise RuntimeError("The planner returned an empty conversational response.")
                await async_save_message(
                    thread_id=thread_id,
                    user_id=user_id,
                    role="assistant",
                    content=response,
                    agent_name=None,
                )
                if completion is not None:
                    completion["phase"] = "completed"
                yield encode_stream_event({"type": "token", "data": response})
                yield encode_stream_event({"type": "chat_complete", "data": {}})
                return

            if final_state.values.get("status") == "awaiting_approval":
                plan_event = {
                    "type": "deep_research_plan",
                    "data": {
                        "workflow_thread_id": deep_thread_id,
                        "plan": final_state.values.get("plan"),
                    },
                }

                yield encode_stream_event(plan_event)
                return

            raise RuntimeError(
                "Deep Research workflow did not pause for plan approval."
            )


        # NORMAL CHAT EXECUTION
        supervisor_agent = create_supervisor_agent(
            False,  # History comes from the DB; do not inherit an older execution checkpoint.
            user_name=user_name,
        )

        final_answer = ""

        activity_events = []
        retrieved_sources = []

        coordinator_started = {
            "event_type": "agent_start",
            "agent": "supervisor_agent",
            "message": "Routing the request",
            "task": request.message,
            "occurred_at": datetime.now(timezone.utc).isoformat(),
        }
        activity_events.append(coordinator_started)
        yield encode_stream_event({"type": "progress", "data": coordinator_started})

        try:
            async for event in stream_supervisor_agent(
                supervisor_agent,
                messages,
                thread_id,
                user_id,
                **({"document_scope": {"document_ids": document_ids,
                    "document_base_url": str(http_request.base_url).rstrip("/") if document_ids and http_request else ""}} if document_ids else {}),
            ):
                if event["type"] == "progress":
                    activity_event = {
                        **event["data"],
                        "occurred_at": datetime.now(timezone.utc).isoformat(),
                    }
                    event = {**event, "data": activity_event}
                    activity_events.append(activity_event)

                elif event["type"] == "sources":
                    source_event = event["data"]
                    source = source_event.get("source", {})
                    source_url = source.get("url")

                    if source_url and not any(
                        item.get("source", {}).get("url") == source_url
                        for item in retrieved_sources
                    ):
                        retrieved_sources.append(source_event)

                if event["type"] == "usage":
                    activity_events.append({"event_type": "usage", **event["data"]})

                if event["type"] == "token":
                    token = event["data"]
                    final_answer += token
                    print(token, end="", flush=True)

                yield encode_stream_event(event)

            coordinator_completed = {
                "event_type": "agent_complete",
                "agent": "supervisor_agent",
                "message": "Answer ready",
                "occurred_at": datetime.now(timezone.utc).isoformat(),
            }
            activity_events.append(coordinator_completed)
            yield encode_stream_event({"type": "progress", "data": coordinator_completed})

        except asyncio.CancelledError:
            print("[CHAT STREAM] Cancellation received!")
            raise

        if final_answer:
            await async_save_message(
                thread_id=thread_id,
                user_id=user_id,
                role="assistant",
                content=final_answer,
                agent_name="supervisor_agent",
                activity=activity_events,
                sources=retrieved_sources,
            )
        yield encode_stream_event({"type": "chat_complete", "data": {}})

async def create_chat_stream(request, user_id, user_name, thread_id, previous_messages, http_request):
    from agents.deep_research.cancellation import controlled_stream
    from agents.deep_research.run_queue import start_run
    completion = {"phase": "awaiting_approval"}
    source = _create_chat_stream(request, user_id, user_name, thread_id, previous_messages, http_request, completion)
    if request.mode == "deep_research":
        run_id = await start_run(thread_id, 0, phase="planning")
        async for frame in controlled_stream(source, run_id, completed_phase=lambda: completion["phase"]):
            yield frame
    else:
        from contextlib import aclosing
        async with aclosing(source):
            async for frame in source:
                yield frame
