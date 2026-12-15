from langchain.agents import create_agent

from config import model
from prompts import SUPERVISOR_PROMPT
from middleware.agent_limit import AgentCallLimitMiddleware
from agents.web_agent import ask_web_agent
from agents.news_agent import ask_news_agent
from agents.research_agent import ask_research_agent
from agents.deep_research.agent import ask_deep_research_agent
from contextlib import aclosing
from agents.retrieval.agent import ask_retrieval_agent
from agents.retrieval.prompts import DOCUMENT_USAGE_PROMPT

def create_supervisor_agent(checkpointer, user_name=None):

    return create_agent(
        model=model,
        tools=[
            ask_web_agent,
            ask_retrieval_agent,
            ask_research_agent,
            ask_news_agent,
            ask_deep_research_agent,
        ],
        system_prompt=SUPERVISOR_PROMPT + DOCUMENT_USAGE_PROMPT,
        name="supervisor_agent",
        checkpointer=checkpointer,
        middleware=[
            AgentCallLimitMiddleware(max_agent_calls=3)
        ],
    )

async def ask_supervisor_agent(
    supervisor_agent,
    messages,
    thread_id,
    document_scope=None,
):
    result = await supervisor_agent.ainvoke(
        {
            "messages": messages
        },
        config={
            "configurable": {
                "thread_id": thread_id,
                **(document_scope or {}),
            }
        },
    )

    final_answer = ""

    for message in result["messages"]:

        if getattr(message, "type", None) == "ai":

            content = getattr(
                message,
                "content",
                ""
            )

            if content:
                final_answer = content

    if final_answer:
        print(
            f"\nSupervisor Assistant:\n"
            f"{final_answer}\n"
        )

    return final_answer

async def stream_supervisor_agent(
    supervisor_agent,
    messages,
    thread_id,
    user_id,
    document_scope=None,
):
    input_tokens = output_tokens = cached_input_tokens = 0
    usage_seen = False
    async with aclosing(
        supervisor_agent.astream(
            {"messages": messages},
            config={
                "configurable": {
                    "thread_id": thread_id,
                    "user_id": user_id,
                    **(document_scope or {}),
                }
            },
            stream_mode=["custom", "messages"],
            version="v2",
        )
    ) as graph_stream:

        async for chunk in graph_stream:

            chunk_type = chunk.get("type")

            # TOOL / AGENT PROGRESS
            if chunk_type == "custom":

                data = chunk.get("data")

                print("[CUSTOM PROGRESS]", data)

                if (
                    isinstance(data, dict)
                    and data.get("event_type") == "source"
                ):
                    yield {
                        "type": "sources",
                        "data": data,
                    }
                else:
                    yield {
                        "type": "progress",
                        "data": data,
                    }
            
            # LLM TOKEN STREAMING
            elif chunk_type == "messages":
        
                message = chunk.get("data")

                if not message:
                    continue

                if isinstance(message, tuple):

                    message_chunk, metadata = message
            
                    agent_name = metadata.get("lc_agent_name")
                    node_name = metadata.get("langgraph_node")

                    # Only Supervisor model tokens
                    if (
                        agent_name == "supervisor_agent"
                        and node_name == "model"
                    ):

                        content = getattr(
                            message_chunk,
                            "content",
                            "",
                        )

                        if isinstance(content, list):
                            content = "".join(
                                block.get("text", "") for block in content
                                if isinstance(block, dict) and block.get("type") == "text"
                            )
                        if isinstance(content, str) and content:
                            yield {"type": "token", "data": content}
                        usage = getattr(message_chunk, "usage_metadata", None)
                        if isinstance(usage, dict):
                            usage_seen = True
                            input_tokens += usage.get("input_tokens", 0)
                            output_tokens += usage.get("output_tokens", 0)
                            cached_input_tokens += (usage.get("input_token_details") or {}).get("cache_read", 0)
    if usage_seen:
        yield {
            "type": "usage",
            "data": {
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "cached_input_tokens": cached_input_tokens,
                "scope": "supervisor",
            },
        }