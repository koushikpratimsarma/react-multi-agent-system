import json
import uuid
from langchain.agents import create_agent
from langgraph.checkpoint.memory import InMemorySaver
from langchain.tools import ToolRuntime, tool
from langchain.agents.middleware import ToolCallLimitMiddleware
from config import model
from prompts import WEB_AGENT_PROMPT
from tools.tavily_search import tavily_web_search

from db.database import async_save_tool_call

checkpointer = InMemorySaver()

web_agent = create_agent(
    model=model,
    tools=[tavily_web_search],
    system_prompt=WEB_AGENT_PROMPT,
    name="web_agent",
    checkpointer=checkpointer,
    middleware=[
        ToolCallLimitMiddleware(
            run_limit=3,
            exit_behavior="continue",
            tool_name="tavily_web_search",
        )
    ],
)

with open("descriptions.json", "r", encoding="utf-8") as f:
    descriptions = json.load(f)

@tool(description=descriptions["web_agent_tool"])

async def ask_web_agent(messages, runtime: ToolRuntime):
    final_answer = ""
    writer = runtime.stream_writer
    query = messages

    if isinstance(messages, list) and messages:
        last_message = messages[-1]

        if isinstance(last_message, dict):
            query = last_message.get("content", "")
        else:
            query = getattr(
                last_message,
                "content",
                str(last_message),
            )

    if not isinstance(query, str):
        query = str(query)

    # WEB AGENT START
    writer({
        "event_type": "agent_start",
        "agent": "web_agent",
        "parent_agent": "supervisor_agent",
        "message": "Web agent started",
        "task": query,
    })

    writer({
        "event_type": "subagent_query",
        "agent": "web_agent",
        "query": query,
    })

    supervisor_thread_id = runtime.config["configurable"]["thread_id"]
    thread_id = f"{supervisor_thread_id}_web"

    invocation_id = str(uuid.uuid4())[:8]

    print(f"[WEB INVOCATION START] {invocation_id}")

    async for chunk in web_agent.astream(
        {"messages": [{"role": "user", "content": query}]},
        config={"configurable": {"thread_id": thread_id}},
        stream_mode=["custom", "updates"],
        version="v2",
    ):
        chunk_type = chunk.get("type")

        if chunk_type == "custom":
            data = chunk.get("data")
            print(f"[WEB PROGRESS] {data}")
            writer(data)

        elif chunk_type == "updates":
            update_data = chunk.get("data") or {}

            for node_update in update_data.values():
                if not isinstance(node_update, dict):
                    continue

                node_messages = node_update.get("messages", [])

                for message in node_messages:
                    if getattr(message, "type", None) == "ai":
                        content = getattr(message, "content", "")

                        if content:
                            final_answer = content

                for message in node_messages:
                    if getattr(message, "type", None) == "ai":
                        content = getattr(message, "content", "")

                        if content:
                            final_answer = content

    print(f"[WEB INVOCATION END] {invocation_id}")

    await async_save_tool_call(
        thread_id=thread_id,
        agent_name="web_agent",
        tool_name="tavily_web_search",
        tool_input=str(messages),
        tool_output=final_answer,
    )

    writer({
        "event_type": "agent_complete",
        "agent": "web_agent",
        "message": "Web agent completed",
        "result": final_answer,
        "has_result": bool(final_answer),
    })

    return final_answer
