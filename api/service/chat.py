
"""Chat orchestration service."""

import json
from uuid import uuid4
from fastapi import Request
import asyncio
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
from db.database import (
    async_save_message,
    create_conversation,
    get_messages,
    verify_conversation_owner,
)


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

    return thread_id, previous_messages


async def create_chat_response(
    request: ChatRequest,
    user_id: int,
    user_name: str,
) -> ChatResponse:

    thread_id, previous_messages = await prepare_chat_context(
        request,
        user_id,
    )

    messages = [
        *previous_messages,
        {"role": "user", "content": request.message},
    ]

    async with AsyncPostgresSaver.from_conn_string(
        POSTGRES_URI
    ) as checkpointer:

        await checkpointer.setup()

        supervisor_agent = create_supervisor_agent(
            checkpointer,
            user_name=user_name,
        )

        await async_save_message(
            thread_id=thread_id,
            user_id=user_id,
            role="user",
            content=request.message,
            agent_name=None,
        )

        answer = await ask_supervisor_agent(
            supervisor_agent,
            messages,
            thread_id,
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


async def create_chat_stream(
    request: ChatRequest,
    user_id: int,
    user_name: str,
    thread_id: str,
    previous_messages: list[dict],
    http_request: Request,
):

    messages = [
        *previous_messages,
        {"role": "user", "content": request.message},
    ]

    yield (
        f"data: {json.dumps({'type': 'thread_id', 'data': thread_id})}\n\n"
    )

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
        )
        deep_research_workflow = create_deep_research_workflow(
            checkpointer
        )
        # DEEP RESEARCH EXECUTION
        if request.mode == "deep_research":

            deep_thread_id = f"{thread_id}_deep_research"

            result = await deep_research_workflow.ainvoke(
                {
                    "query": request.message,
                    "plan": None,
                    "approved_plan": None,
                    "research_findings": [],
                    "final_report": None,
                    "status": "pending",
                },
                config={
                    "configurable": {
                        "thread_id": deep_thread_id,
                    }
                },
            )

            interrupts = result.get("__interrupt__", [])

            if interrupts:
                interrupt_data = interrupts[0].value

                plan_event = {
                    "type": "deep_research_plan",
                    "data": {
                        "workflow_thread_id": deep_thread_id,
                        **interrupt_data,
                    },
                }

                yield f"data: {json.dumps(plan_event, default=str)}\n\n"
                return

            raise RuntimeError(
                "Deep Research workflow did not pause for plan approval."
            )


        # NORMAL CHAT EXECUTION
        supervisor_agent = create_supervisor_agent(
            checkpointer,
            user_name=user_name,
        )

        final_answer = ""

        activity_events = []
        retrieved_sources = []

        try:
            async for event in stream_supervisor_agent(
                supervisor_agent,
                messages,
                thread_id,
                user_id,
            ):
                if event["type"] == "progress":
                    activity_events.append(event["data"])

                elif event["type"] == "sources":
                    source_event = event["data"]
                    source = source_event.get("source", {})
                    source_url = source.get("url")

                    if source_url and not any(
                        item.get("source", {}).get("url") == source_url
                        for item in retrieved_sources
                    ):
                        retrieved_sources.append(source_event)

                if event["type"] == "token":
                    token = event["data"]
                    final_answer += token
                    print(token, end="", flush=True)

                yield f"data: {json.dumps(event, default=str)}\n\n"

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
