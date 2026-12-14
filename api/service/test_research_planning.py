"""Planning and conversation regressions without live providers or a database."""
import ast
import asyncio
import json
import logging
import unittest
from contextlib import aclosing, asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import TypedDict
from unittest.mock import AsyncMock, Mock

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import StateGraph, START, END
from langgraph.types import interrupt
from pydantic import ValidationError
from langchain_core.exceptions import OutputParserException

from api.service.chat_context import conversation_messages


def load_planner(provider):
    tree = ast.parse(Path("agents/deep_research/planner.py").read_text(encoding="utf-8"))
    tree.body = [
        node for node in tree.body
        if not (isinstance(node, ast.ImportFrom) and node.module == "config")
    ]
    namespace = {"__name__": __name__, "model": provider}
    exec(compile(tree, "planner.py", "exec"), namespace)
    return SimpleNamespace(**namespace)


def load_workflow(planner, generate, events):
    tree = ast.parse(Path("agents/deep_research/workflow.py").read_text(encoding="utf-8"))
    names = {
        "DeepResearchState", "planning_node", "route_after_planning",
        "approval_node", "route_after_approval", "create_deep_research_workflow",
    }
    nodes = [node for node in tree.body if getattr(node, "name", None) in names]

    async def unexpected_research(state):
        raise AssertionError("Research must wait for approval.")

    namespace = {
        "__name__": __name__, "TypedDict": TypedDict,
        "StateGraph": StateGraph, "START": START, "END": END,
        "interrupt": interrupt, "ResearchPlan": planner.ResearchPlan,
        "ResearchReply": planner.ResearchReply,
        "PlanningOutputError": planner.PlanningOutputError,
        "generate_research_plan": generate, "get_stream_writer": lambda: events.append,
        "research_execution_node": unexpected_research, "synthesis_node": unexpected_research,
    }
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "workflow.py", "exec"), namespace)
    return namespace["create_deep_research_workflow"](InMemorySaver())


class PlanningDecisionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.structured = SimpleNamespace(ainvoke=AsyncMock())
        self.provider = SimpleNamespace(with_structured_output=Mock(return_value=self.structured))
        self.planner = load_planner(self.provider)

    def plan(self):
        return self.planner.ResearchPlan(
            research_topic="Urban cooling",
            objective="Compare effectiveness and cost",
            research_questions=[
                "Which strategies lower urban temperatures?",
                "What are their costs and maintenance needs?",
                "How does local climate affect their performance?",
            ],
        )

    async def test_conversational_requests_use_model_generated_replies(self):
        for query in ("hi", "thanks", "please help", "can you research something?"):
            with self.subTest(query=query):
                response = "Model-generated clarification for: " + query
                self.structured.ainvoke.return_value = self.planner.PlanningDecision(
                    result=self.planner.ResearchReply(response=response),
                )
                result = await self.planner.generate_research_plan(query)
                self.assertIsInstance(result, self.planner.ResearchReply)
                self.assertEqual(result.response, response)
                self.assertEqual(
                    self.structured.ainvoke.await_args.args[0][-1],
                    {"role": "user", "content": query},
                )

    async def test_a_real_topic_keeps_its_plan_and_conversation_context(self):
        plan = self.plan()
        self.structured.ainvoke.return_value = self.planner.PlanningDecision(result=plan)
        messages = [
            {"role": "user", "content": "Compare urban cooling strategies"},
            {"role": "assistant", "content": "Which outcomes matter?"},
            {"role": "user", "content": "Cost and effectiveness"},
        ]
        result = await self.planner.generate_research_plan(
            "Cost and effectiveness", messages=messages,
        )
        self.assertEqual(result, plan)
        self.assertEqual(self.structured.ainvoke.await_args.args[0][1:], messages)

    def invalid_result(self):
        try:
            self.planner.PlanningDecision.model_validate({"plan": None, "reply": None})
        except ValidationError as exc:
            return exc
        raise AssertionError("An empty decision must fail validation.")

    def test_schema_requires_a_nonnull_result_and_nonempty_reply(self):
        schema = self.planner.PlanningDecision.model_json_schema()
        self.assertIn("result", schema["required"])
        for payload in ({}, {"plan": None, "reply": None}, {"result": None}, {"result": {}}):
            with self.subTest(payload=payload), self.assertRaises(ValidationError):
                self.planner.PlanningDecision.model_validate(payload)
        with self.assertRaises(ValidationError):
            self.planner.ResearchReply(response="   ")

    async def test_plan_generation_is_signalled_before_the_plan_finishes_streaming(self):
        started = []
        expected = self.plan()

        async def stream(messages):
            yield {"result": {}}
            self.assertEqual(started, [])
            yield {"result": {"research_topic": "Urban cooling"}}
            self.assertEqual(started, ["generating"])
            yield {"result": {"research_topic": "Urban cooling", "objective": "Compare"}}
            self.assertEqual(started, ["generating"])
            yield {"result": expected.model_dump()}

        self.structured.astream = stream
        result = await self.planner.generate_research_plan(
            "Compare urban cooling", on_plan_started=lambda: started.append("generating"),
        )
        self.assertEqual(result, expected)
        self.assertEqual(started, ["generating"])
        self.structured.ainvoke.assert_not_awaited()

    async def test_conversational_stream_does_not_signal_plan_generation(self):
        started = []

        async def stream(messages):
            yield {"result": {"response": "Hello"}}
            yield {"result": {"response": "Hello! How can I help?"}}

        self.structured.astream = stream
        result = await self.planner.generate_research_plan(
            "hi", on_plan_started=lambda: started.append("generating"),
        )
        self.assertIsInstance(result, self.planner.ResearchReply)
        self.assertEqual(started, [])

    async def test_invalid_stream_is_retried_and_still_validated(self):
        calls = []
        async def stream(messages):
            calls.append(messages)
            yield {"result": None} if len(calls) == 1 else {"result": {"response": "How can I help?"}}
        self.structured.astream = stream
        result = await self.planner.generate_research_plan("hi", on_plan_started=lambda: None)
        self.assertIsInstance(result, self.planner.ResearchReply)
        self.assertEqual(len(calls), 2)

    async def test_null_decision_is_retried_with_format_feedback(self):
        expected = self.planner.ResearchReply(response="How can I help?")
        self.structured.ainvoke.side_effect = [
            self.invalid_result(), self.planner.PlanningDecision(result=expected),
        ]
        self.assertEqual(await self.planner.generate_research_plan("hi"), expected)
        self.assertEqual(self.structured.ainvoke.await_count, 2)
        feedback = self.structured.ainvoke.await_args.args[0][-1]["content"]
        self.assertIn("REQUIRED", feedback)
        self.assertIn("non-null result", feedback)

    async def test_invalid_json_can_recover_to_a_real_plan(self):
        expected = self.plan()
        self.structured.ainvoke.side_effect = [
            OutputParserException("Invalid JSON"), self.planner.PlanningDecision(result=expected),
        ]
        self.assertEqual(await self.planner.generate_research_plan("Compare urban cooling"), expected)
        self.assertEqual(self.structured.ainvoke.await_count, 2)

    async def test_retries_are_bounded_without_inventing_a_reply(self):
        self.structured.ainvoke.side_effect = self.invalid_result()
        with self.assertRaises(self.planner.PlanningOutputError):
            await self.planner.generate_research_plan("hi")
        self.assertEqual(self.structured.ainvoke.await_count, 3)

    async def test_provider_failure_and_cancellation_are_not_retried_as_format_errors(self):
        for error in (ConnectionError("Offline"), asyncio.CancelledError()):
            with self.subTest(error=type(error).__name__):
                self.structured.ainvoke.reset_mock()
                self.structured.ainvoke.side_effect = error
                with self.assertRaises(type(error)):
                    await self.planner.generate_research_plan("hi")
                self.assertEqual(self.structured.ainvoke.await_count, 1)

    async def test_invalid_planning_ends_cleanly_without_approval(self):
        generate = AsyncMock(side_effect=self.planner.PlanningOutputError("Please try again."))
        workflow = load_workflow(self.planner, generate, [])
        state = await workflow.ainvoke(
            {"query": "hi", "messages": []},
            {"configurable": {"thread_id": "invalid"}},
        )
        self.assertEqual(state["status"], "failed")
        self.assertEqual(state["error"], "Please try again.")
        self.assertIsNone(state["plan"])
        self.assertNotIn("__interrupt__", state)

    async def test_conversational_workflow_ends_without_plan_approval(self):
        events = []
        generate = AsyncMock(return_value=self.planner.ResearchReply(
            response="What would you like to investigate?",
        ))
        workflow = load_workflow(self.planner, generate, events)
        config = {"configurable": {"thread_id": "reply"}}
        state = await workflow.ainvoke(
            {"query": "hi", "messages": [{"role": "user", "content": "hi"}]},
            config,
        )
        self.assertEqual(state["status"], "responded")
        self.assertEqual(state["response"], "What would you like to investigate?")
        self.assertIsNone(state["plan"])
        self.assertNotIn("__interrupt__", state)
        self.assertEqual((await workflow.aget_state(config)).next, ())
        self.assertNotIn("planning_completed", [item["event"] for item in events])

    async def test_real_plan_still_pauses_before_any_research(self):
        generate = AsyncMock(return_value=self.plan())
        workflow = load_workflow(self.planner, generate, [])
        state = await workflow.ainvoke(
            {"query": "Compare urban cooling", "messages": []},
            {"configurable": {"thread_id": "plan"}},
        )
        self.assertEqual(state["status"], "awaiting_approval")
        self.assertIsNone(state["response"])
        self.assertEqual(len(state["plan"]["research_questions"]), 3)
        self.assertTrue(state["__interrupt__"])


class PlanningStreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_model_reply_is_saved_and_completed_as_conversation(self):
        await self.check_stream("responded")

    async def test_invalid_planning_is_an_error_event_instead_of_a_server_exception(self):
        await self.check_stream("failed")

    async def check_stream(self, outcome):
        tree = ast.parse(Path("api/service/chat.py").read_text(encoding="utf-8"))
        nodes = [
            node for node in tree.body
            if getattr(node, "name", None) in {"_create_chat_stream", "encode_stream_event"}
        ]
        saver = SimpleNamespace(setup=AsyncMock())

        @asynccontextmanager
        async def connection(_):
            yield saver

        captured = {}
        response = "Which subject would you like to explore?"

        async def workflow_stream(state, **kwargs):
            captured.update(state)
            yield {"type": "custom", "data": {"event": "planning_started"}}

        workflow = SimpleNamespace(
            astream=workflow_stream,
            aget_state=AsyncMock(return_value=SimpleNamespace(
                values={"status": outcome, "response": response, "plan": None, "error": "Please retry planning."},
            )),
        )
        save = AsyncMock()
        namespace = {
            "json": json, "datetime": datetime, "timezone": timezone,
            "asyncio": asyncio, "aclosing": aclosing, "logging": logging,
            "PLAN_GENERATION_TIMEOUT_SECONDS": 30, "__name__": __name__,
            "ChatRequest": object, "Request": object, "POSTGRES_URI": "test",
            "conversation_messages": conversation_messages,
            "AsyncPostgresSaver": SimpleNamespace(from_conn_string=connection),
            "async_save_message": save,
            "create_deep_research_workflow": Mock(return_value=workflow),
        }
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "chat.py", "exec"), namespace)
        completion = {"phase": "awaiting_approval"}
        frames = [frame async for frame in namespace["_create_chat_stream"](
            SimpleNamespace(message="hi", mode="deep_research"),
            5, "Tester", "conversation", [], object(), completion,
        )]
        events = [json.loads(frame.removeprefix("data: ").strip()) for frame in frames]
        if outcome == "failed":
            self.assertEqual(events[-1]["type"], "error")
            self.assertEqual(events[-1]["data"]["message"], "Please retry planning.")
            self.assertEqual(completion["phase"], "failed")
            self.assertNotIn("deep_research_plan", [event["type"] for event in events])
            self.assertFalse(any(call.kwargs["role"] == "assistant" for call in save.await_args_list))
            return
        self.assertEqual(events[-1]["type"], "chat_complete")
        self.assertEqual([event["data"] for event in events if event["type"] == "token"], [response])
        self.assertNotIn("deep_research_plan", [event["type"] for event in events])
        self.assertEqual(completion["phase"], "completed")
        self.assertEqual(captured["messages"], [{"role": "user", "content": "hi"}])
        self.assertEqual(save.await_args.kwargs["content"], response)
        self.assertIsNone(save.await_args.kwargs["agent_name"])


if __name__ == "__main__":
    unittest.main()
