
from langchain.agents.middleware import AgentMiddleware


class AgentCallLimitMiddleware(AgentMiddleware):
    """Limit the number of agent calls per supervisor run."""

    def __init__(self, max_agent_calls: int = 5):
        self.max_agent_calls = max_agent_calls

    def wrap_tool_call(self, request, handler):
        state = request.state

        count = state.get("agent_call_count", 0)

        if count >= self.max_agent_calls:
            raise RuntimeError(
                f"Agent call limit of {self.max_agent_calls} reached."
            )

        state["agent_call_count"] = count + 1

        print(
            f"[AGENT LIMIT] "
            f"{state['agent_call_count']}/{self.max_agent_calls}"
        )

        return handler(request)

    async def awrap_tool_call(self, request, handler):
        state = request.state

        count = state.get("agent_call_count", 0)

        if count >= self.max_agent_calls:
            raise RuntimeError(
                f"Agent call limit of {self.max_agent_calls} reached."
            )

        state["agent_call_count"] = count + 1

        print(
            f"[AGENT LIMIT] "
            f"{state['agent_call_count']}/{self.max_agent_calls}"
        )

        return await handler(request)
