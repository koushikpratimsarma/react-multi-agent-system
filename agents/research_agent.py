import json
from langchain.agents import create_agent
from langgraph.checkpoint.memory import InMemorySaver
from langchain.tools import ToolRuntime, tool
from langchain.agents.middleware import ToolCallLimitMiddleware
from config import model
from prompts import RESEARCH_AGENT_PROMPT
from db.database import async_save_message
from tools.tavily_search import tavily_web_search
from tools.crawl_html import crawl_html_page
from tools.pdf_url_reader import extract_pdf_text
from agents.arxiv_agent import ask_arxiv_agent

checkpointer = InMemorySaver()

research_agent = create_agent(
    model=model,
    tools=[
        tavily_web_search,
        crawl_html_page,
        extract_pdf_text,
        ask_arxiv_agent,
    ],
    system_prompt=RESEARCH_AGENT_PROMPT,
    name="research_agent",
    checkpointer=checkpointer,
    middleware=[
        ToolCallLimitMiddleware(
            run_limit=8,
            exit_behavior="continue",
        )
    ],
)

with open("descriptions.json", "r", encoding="utf-8") as f:
    descriptions = json.load(f)
    
@tool(description=descriptions["research_agent_tool"])
async def ask_research_agent(messages, runtime: ToolRuntime):
    final_answer = ""
    writer = runtime.stream_writer
    query = ""

    if isinstance(messages, list) and messages:
        last_message = messages[-1]

        if isinstance(last_message, dict):
            query = last_message.get("content", "")
        else:
            query = getattr(last_message, "content", str(last_message))

    elif isinstance(messages, str):
        query = messages

    if not isinstance(query, str):
        query = str(query)

    # RESEARCH AGENT START
    writer({
        "event_type": "agent_start",
        "agent": "research_agent",
        "parent_agent": "supervisor_agent",
        "message": "Research agent started",
        "task": query,
    })
    writer({
        "event_type": "subagent_query",
        "agent": "research_agent",
        "query": query,
    })

    # RESEARCH AGENT STREAM
    supervisor_thread_id = runtime.config["configurable"]["thread_id"]
    research_thread_id = f"{supervisor_thread_id}_research"

    async for chunk in research_agent.astream(
        {
            "messages": [{"role": "user", "content": query}]
        },
        config={
            "configurable":{
                "thread_id": research_thread_id
            }
        },
        stream_mode=["custom", "updates"],
        version="v2",
    ):
        chunk_type = chunk.get("type")

        # CUSTOM EVENTS
        if chunk_type == "custom":

            data = chunk.get("data")

            print(
                f"[RESEARCH PROGRESS] {data}"
            )

            # Forward the event to Supervisor
            writer(data)

        # AGENT UPDATES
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

                    if getattr(
                        message,
                        "type",
                        None
                    ) == "ai":

                        content = getattr(
                            message,
                            "content",
                            ""
                        )

                        if content:

                            final_answer = content

    # SAVE RESEARCH RESULT
    user_id = runtime.config["configurable"]["user_id"]

    await async_save_message(
        thread_id=supervisor_thread_id,
        user_id=user_id,
        role="assistant",
        content=final_answer,
        agent_name="research_agent",
    )

    # RESEARCH AGENT COMPLETE
    writer({
        "event_type": "agent_complete",
        "agent": "research_agent",
        "message": "Research agent completed",
        "result": final_answer,
    })

    return final_answer