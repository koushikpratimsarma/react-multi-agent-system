"""Regressions for fresh turns after a prior research topic. No provider or DB required."""
import asyncio
import ast
import json
import re
import unittest
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from api.service.chat_context import conversation_messages


class ChatContextTests(unittest.TestCase):
    def test_latest_question_is_last_and_history_is_not_mutated(self):
        history = [
            {"role": "user", "content": "research self evolving agents"},
            {"role": "assistant", "content": "Internal research result", "agent_name": "research_agent"},
            {"role": "assistant", "content": "Self-evolving agents summary", "agent_name": "supervisor_agent"},
        ]
        messages = conversation_messages(history, "tell me the current weather in delhi")
        self.assertEqual(messages, [
            {"role": "user", "content": "research self evolving agents"},
            {"role": "assistant", "content": "Self-evolving agents summary"},
            {"role": "user", "content": "tell me the current weather in delhi"},
        ])
        self.assertEqual(len(history), 3)

    def test_deep_report_is_available_for_explicit_followups(self):
        messages = conversation_messages([
            {"role": "assistant", "content": "Final research", "agent_name": "deep_research_report"},
        ], "Explain its limitations")
        self.assertEqual(messages[0]["content"], "Final research")
        self.assertEqual(messages[-1]["content"], "Explain its limitations")


class ChatStreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_new_questions_use_fresh_execution_and_only_their_own_stream(self):
        # Load the real orchestration functions with external services injected.
        # This avoids importing provider clients or opening a database during the test.
        module = ast.parse(Path("api/service/chat.py").read_text(encoding="utf-8"))
        functions = [node for node in module.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
                     and node.name in {"encode_stream_event", "_create_chat_stream"}]
        saver = SimpleNamespace(setup=AsyncMock())

        @asynccontextmanager
        async def connection(_):
            yield saver

        captured = []
        async def supervisor_stream(agent, messages, thread_id, user_id):
            captured.append((messages, thread_id, user_id))
            yield {"type": "token", "data": "Answer for: " + messages[-1]["content"]}

        create_supervisor = Mock(return_value=object())
        save = AsyncMock()
        namespace = dict(json=json, re=re, asyncio=asyncio, datetime=datetime, timezone=timezone,
                         ChatRequest=object, Request=object, POSTGRES_URI="test",
                         conversation_messages=conversation_messages,
                         AsyncPostgresSaver=SimpleNamespace(from_conn_string=connection),
                         async_save_message=save,
                         create_deep_research_workflow=Mock(),
                         create_supervisor_agent=create_supervisor,
                         stream_supervisor_agent=supervisor_stream)
        exec(compile(ast.Module(body=functions, type_ignores=[]), "api/service/chat.py", "exec"), namespace)
        history = [
            {"role": "user", "content": "research self evolving agents"},
            {"role": "assistant", "content": "Old internal agent result", "agent_name": "research_agent"},
            {"role": "assistant", "content": "Previous synthesis", "agent_name": "supervisor_agent"},
        ]
        for question in ["tell me the current weather in delhi", "What is the weather in Mumbai?"]:
            request = SimpleNamespace(message=question, mode="chat")
            frames = [frame async for frame in namespace["_create_chat_stream"](
                request, 5, "Tester", "same-conversation", history, object())]
            events = [json.loads(frame.removeprefix("data: ").strip()) for frame in frames]
            tokens = "".join(event["data"] for event in events if event["type"] == "token")
            self.assertEqual(tokens, "Answer for: " + question)
            self.assertEqual(captured[-1][0][-1], {"role": "user", "content": question})
            self.assertNotIn("Old internal agent result", str(captured[-1][0]))
        self.assertEqual(create_supervisor.call_count, 2)
        self.assertTrue(all(call.args[0] is False for call in create_supervisor.call_args_list))
        self.assertEqual([call.kwargs["content"] for call in save.call_args_list if call.kwargs["role"] == "assistant"],
                         ["Answer for: tell me the current weather in delhi", "Answer for: What is the weather in Mumbai?"])


class SupervisorTelemetryTests(unittest.IsolatedAsyncioTestCase):
    async def test_usage_is_real_and_private_content_is_not_streamed(self):
        from contextlib import aclosing
        module = ast.parse(Path("agents/supervisor_agent.py").read_text(encoding="utf-8"))
        function = next(node for node in module.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "stream_supervisor_agent")
        async def chunks(*args, **kwargs):
            yield {"type": "messages", "data": (
                SimpleNamespace(content=[{"type": "reasoning", "text": "Private reasoning"}, {"type": "text", "text": "Public answer"}],
                                usage_metadata={"input_tokens": 120, "output_tokens": 30, "input_token_details": {"cache_read": 40}}),
                {"lc_agent_name": "supervisor_agent", "langgraph_node": "model"})}
        namespace = {"aclosing": aclosing}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "agents/supervisor_agent.py", "exec"), namespace)
        events = [event async for event in namespace["stream_supervisor_agent"](
            SimpleNamespace(astream=chunks), [], "conversation", 5)]
        self.assertEqual(events, [
            {"type": "token", "data": "Public answer"},
            {"type": "usage", "data": {"input_tokens": 120, "output_tokens": 30, "cached_input_tokens": 40, "scope": "supervisor"}},
        ])


if __name__ == "__main__":
    unittest.main()
