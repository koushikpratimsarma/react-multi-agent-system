"""Build a turn's context from visible conversation messages, once."""

def conversation_messages(history: list[dict], latest_query: str) -> list[dict]:
    """Keep conversational memory without feeding saved internal agent results back in."""
    visible_agents = {None, "supervisor_agent", "deep_research_report"}
    messages = [
        {"role": item["role"], "content": item["content"]}
        for item in history
        if item.get("role") == "user"
        or (item.get("role") == "assistant" and item.get("agent_name") in visible_agents)
    ]
    return [*messages, {"role": "user", "content": latest_query}]
