"""Regression tests for chat routing and research planning (no external services)."""
import asyncio
import importlib.util
import json
from contextlib import asynccontextmanager
from pathlib import Path
from types import ModuleType, SimpleNamespace
import sys
import unittest
from unittest.mock import AsyncMock, Mock, patch


def stub_module(name, **attributes):
    module = ModuleType(name)
    module.__dict__.update(attributes)
    return module


def load_service():
    modules = {
        "fastapi": stub_module("fastapi", Request=object, HTTPException=RuntimeError, status=SimpleNamespace()),
        "langchain_core.runnables": stub_module("langchain_core.runnables", RunnableConfig=dict),
        "langgraph.checkpoint.postgres.aio": stub_module(
            "langgraph.checkpoint.postgres.aio", AsyncPostgresSaver=SimpleNamespace(from_conn_string=Mock())),
        "agents.deep_research.workflow": stub_module(
            "agents.deep_research.workflow", create_deep_research_workflow=Mock()),
        "agents.supervisor_agent": stub_module(
            "agents.supervisor_agent", ask_supervisor_agent=AsyncMock(),
            create_supervisor_agent=Mock(), stream_supervisor_agent=Mock()),
        "api.schemas.chat": stub_module("api.schemas.chat", ChatRequest=SimpleNamespace, ChatResponse=SimpleNamespace),
        "documents.context": stub_module(
            "documents.context", attach_to_conversation=AsyncMock(), include_previews=AsyncMock()),
        "config": stub_module("config", POSTGRES_URI="unused-test-database"),
        "db.database": stub_module(
            "db.database", async_save_message=AsyncMock(), create_conversation=AsyncMock(),
            get_messages=AsyncMock(), verify_conversation_owner=AsyncMock()),
    }
    source = Path(__file__).resolve().parents[1] / "api/service/chat.py"
    spec = importlib.util.spec_from_file_location("chat_service_under_test", source)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


class ChatRoutingTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.service = load_service()

    async def events(self, message, mode="deep_research"):
        request = SimpleNamespace(message=message, mode=mode, thread_id="conversation")
        return [json.loads(item.removeprefix("data:").strip()) async for item in
                self.service._create_chat_stream(request, 1, "Test", "conversation", [], None)]

    def configure_workflow(self, stream):
        @asynccontextmanager
        async def checkpoint_context(_uri):
            yield SimpleNamespace(setup=AsyncMock())
        self.service.AsyncPostgresSaver.from_conn_string.side_effect = checkpoint_context
        workflow = SimpleNamespace(
            astream=Mock(side_effect=stream),
            aget_state=AsyncMock(return_value=SimpleNamespace(values={
                "status": "awaiting_approval", "plan": {"research_topic": "Battery storage"},
            })),
        )
        self.service.create_deep_research_workflow.return_value = workflow
        return workflow

    async def test_chat_messages_use_supervisor_instead_of_canned_replies(self):
        async def model_stream(*args, **kwargs):
            yield {"type": "token", "data": "A response from the model"}
        self.configure_workflow(model_stream)
        self.service.stream_supervisor_agent.side_effect = model_stream
        for message in ("hi", "what are you doing", "how are you"):
            with self.subTest(message=message):
                events = await self.events(message, mode="chat")
                tokens = [event["data"] for event in events if event["type"] == "token"]
                self.assertEqual(tokens, ["A response from the model"])
        self.assertEqual(self.service.create_supervisor_agent.call_count, 3)
        self.assertEqual(self.service.stream_supervisor_agent.call_count, 3)
        self.service.create_deep_research_workflow.assert_not_called()
        self.assertEqual(self.service.async_save_message.await_count, 6)

    async def test_non_streaming_chat_uses_supervisor(self):
        self.configure_workflow(None)
        self.service.prepare_chat_context = AsyncMock(return_value=("conversation", []))
        self.service.ask_supervisor_agent.return_value = "A response from the model"
        response = await self.service.create_chat_response(
            SimpleNamespace(message="what are you doing", mode="chat"), 1, "Test")
        self.assertEqual(response.answer, "A response from the model")
        self.service.ask_supervisor_agent.assert_awaited_once()
        self.service.create_supervisor_agent.assert_called_once()
        self.assertEqual(self.service.async_save_message.await_count, 2)

    async def test_research_request_still_returns_a_plan(self):
        async def stream(*args, **kwargs):
            yield {"type": "custom", "data": {"event": "planning_started"}}
        workflow = self.configure_workflow(stream)
        events = await self.events("Compare battery storage technologies")
        self.assertEqual(events[-1]["type"], "deep_research_plan")
        workflow.astream.assert_called_once()
        self.service.async_save_message.assert_awaited_once()

    async def test_slow_planning_is_cancelled_and_returns_visible_error(self):
        cancelled = asyncio.Event()
        async def stream(*args, **kwargs):
            try:
                yield {"type": "custom", "data": {"event": "planning_started"}}
                await asyncio.sleep(10)
            finally:
                cancelled.set()
        workflow = self.configure_workflow(stream)
        self.service.PLAN_GENERATION_TIMEOUT_SECONDS = 0.01
        events = await self.events("Compare battery storage technologies")
        self.assertTrue(cancelled.is_set())
        self.assertEqual(events[-2]["data"]["event"], "planning_failed")
        self.assertEqual(events[-1]["type"], "error")
        self.assertIn("took too long", events[-1]["data"]["message"])
        workflow.aget_state.assert_not_awaited()

    async def test_provider_failure_returns_visible_error(self):
        async def stream(*args, **kwargs):
            yield {"type": "custom", "data": {"event": "planning_started"}}
            raise RuntimeError("provider unavailable")
        self.configure_workflow(stream)
        with self.assertLogs(self.service.__name__, level="ERROR"):
            events = await self.events("Compare battery storage technologies")
        self.assertEqual(events[-2]["data"]["event"], "planning_failed")
        self.assertEqual(events[-1]["type"], "error")
        self.assertNotIn("provider unavailable", events[-1]["data"]["message"])

    async def test_closing_planning_stream_cleans_up_workflow(self):
        closed = asyncio.Event()
        async def stream(*args, **kwargs):
            try:
                yield {"type": "custom", "data": {"event": "planning_started"}}
                await asyncio.sleep(10)
            finally:
                closed.set()
        self.configure_workflow(stream)
        request = SimpleNamespace(message="Compare battery storage technologies", mode="deep_research")
        response = self.service._create_chat_stream(request, 1, "Test", "conversation", [], None)
        await anext(response)
        await anext(response)
        await anext(response)
        await response.aclose()
        self.assertTrue(closed.is_set())


if __name__ == "__main__":
    unittest.main()
