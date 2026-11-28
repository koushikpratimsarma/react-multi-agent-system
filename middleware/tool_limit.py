from contextvars import ContextVar

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import ToolMessage


tool_call_counter = ContextVar("tool_call_counter", default=None)


class ToolCallLimitMiddleware(AgentMiddleware):
    """Limit tool calls within one agent invocation."""

    def __init__(self, max_tool_calls: int = 3):
        self.max_tool_calls = max_tool_calls

    def _check_limit(self, request):
        counter = tool_call_counter.get()

        if counter is None:
            counter = {"count": 0}
            tool_call_counter.set(counter)

        if counter["count"] >= self.max_tool_calls:
            print(
                f"[TOOL LIMIT] {self.max_tool_calls}/"
                f"{self.max_tool_calls} - LIMIT REACHED"
            )

            return ToolMessage(
                content=(
                    "Tool call limit reached. Do not search again. "
                    "Use the results already collected to generate "
                    "your final answer."
                ),
                tool_call_id=request.tool_call["id"],
            )

        counter["count"] += 1

        print(
            f"[TOOL LIMIT] {counter['count']}/"
            f"{self.max_tool_calls}"
        )

        return None

    def wrap_tool_call(self, request, handler):
        result = self._check_limit(request)

        if result is not None:
            return result

        return handler(request)

    async def awrap_tool_call(self, request, handler):
        result = self._check_limit(request)

        if result is not None:
            return result

        return await handler(request)