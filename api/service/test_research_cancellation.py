"""Cancellation regressions without a live provider or database."""
import ast
import asyncio
import unittest
from contextlib import aclosing
from pathlib import Path
from time import monotonic
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch


def load_control(check, finish):
    tree = ast.parse(Path("agents/deep_research/cancellation.py").read_text(encoding="utf-8"))
    function = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef))
    namespace = dict(asyncio=asyncio, aclosing=aclosing, monotonic=monotonic, run_phase=check, finish_run=finish)
    exec(compile(ast.Module(body=[function], type_ignores=[]), "cancellation.py", "exec"), namespace)
    return namespace["controlled_stream"]


class CancellationTests(unittest.IsolatedAsyncioTestCase):
    async def test_stop_acknowledges_only_after_provider_and_children_close(self):
        requested = False
        stopped = asyncio.Event()
        child_stopped = asyncio.Event()
        async def child():
            try:
                await asyncio.Future()
            finally:
                child_stopped.set()
        async def source():
            task = asyncio.create_task(child())
            try:
                await asyncio.sleep(0)
                yield "first progress"
                await asyncio.Future()
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                stopped.set()
        async def phase(_):
            return "cancel_requested" if requested else "researching"
        finish = AsyncMock(return_value="cancelled")
        stream = load_control(phase, finish)(source(), "run")
        self.assertEqual(await anext(stream), "first progress")
        requested = True
        await asyncio.wait_for(stopped.wait(), 2)
        ack = await asyncio.wait_for(anext(stream), 2)
        self.assertIn("deep_research_cancelled", ack)
        self.assertTrue(stopped.is_set())
        self.assertTrue(child_stopped.is_set())
        finish.assert_awaited_once_with("run", "cancelled")
        await stream.aclose()

    async def test_disconnect_also_closes_the_actual_worker(self):
        stopped = asyncio.Event()
        async def source():
            try:
                yield "progress"
                await asyncio.Future()
            finally:
                stopped.set()
        finish = AsyncMock(return_value="cancelled")
        stream = load_control(AsyncMock(return_value="planning"), finish)(source(), "plan")
        await anext(stream)
        await stream.aclose()
        self.assertTrue(stopped.is_set())
        finish.assert_awaited_once_with("plan", "cancelled")

    async def test_finished_plan_remains_available_for_approval(self):
        async def source():
            yield "generated plan"
        finish = AsyncMock(return_value="awaiting_approval")
        stream = load_control(AsyncMock(return_value="planning"), finish)(source(), "plan", "awaiting_approval")
        self.assertEqual([frame async for frame in stream], ["generated plan"])
        finish.assert_awaited_once_with("plan", "awaiting_approval")

    async def test_conversational_completion_does_not_wait_for_plan_approval(self):
        phase = {"value": "awaiting_approval"}
        async def source():
            phase["value"] = "completed"
            yield "model reply"
        finish = AsyncMock(return_value="completed")
        stream = load_control(AsyncMock(return_value="planning"), finish)(
            source(), "reply", completed_phase=lambda: phase["value"],
        )
        self.assertEqual([frame async for frame in stream], ["model reply"])
        finish.assert_awaited_once_with("reply", "completed")

    async def test_worker_errors_are_not_reported_as_success(self):
        async def source():
            yield "progress"
            raise ValueError("provider failed")
        finish = AsyncMock(return_value="failed")
        stream = load_control(AsyncMock(return_value="researching"), finish)(source(), "run")
        with self.assertRaisesRegex(ValueError, "provider failed"):
            _ = [frame async for frame in stream]
        finish.assert_awaited_once_with("run", "failed")

    async def test_real_workflow_cancels_all_parallel_question_tasks(self):
        tree = ast.parse(Path("agents/deep_research/workflow.py").read_text(encoding="utf-8"))
        function = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "research_execution_node")
        started = asyncio.Event()
        counts = {"started": 0, "stopped": 0}
        async def provider(*args, **kwargs):
            try:
                counts["started"] += 1
                if counts["started"] == 3:
                    started.set()
                yield {"type": "custom", "data": {"event_type": "tool_start"}}
                await asyncio.Future()
            finally:
                counts["stopped"] += 1
        namespace = {"DeepResearchState": dict, "get_stream_writer": lambda: lambda event: None,
                     "deep_research_agent": SimpleNamespace(astream=provider)}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "workflow.py", "exec"), namespace)
        queue_module = SimpleNamespace(take_questions=AsyncMock(return_value=[]))
        with patch.dict("sys.modules", {"agents.deep_research.run_queue": queue_module}):
            task = asyncio.create_task(namespace["research_execution_node"](
                {"approved_plan": {"research_topic": "RAG", "objective": "Research", "research_questions": ["One", "Two", "Three"]}},
                {"configurable": {}}))
            await asyncio.wait_for(started.wait(), 2)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.assertEqual(counts, {"started": 3, "stopped": 3})


class CancelEndpointTests(unittest.IsolatedAsyncioTestCase):
    def load_endpoint(self, owner, request_cancel, phase):
        tree = ast.parse(Path("api/router/chat.py").read_text(encoding="utf-8"))
        function = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "cancel_deep_research")
        function.decorator_list = []
        class HTTPError(Exception):
            def __init__(self, status_code, detail):
                self.status_code = status_code
                super().__init__(detail)
        namespace = dict(asyncio=asyncio, ResearchCancelRequest=object, UserOut=object,
                         Depends=lambda value: None, get_current_user=lambda: None,
                         HTTPException=HTTPError, verify_conversation_owner=owner,
                         request_cancellation=request_cancel, run_phase=phase)
        exec(compile(ast.Module(body=[function], type_ignores=[]), "api/router/chat.py", "exec"), namespace)
        return namespace["cancel_deep_research"], HTTPError

    async def test_other_users_cannot_cancel_a_conversation(self):
        request_cancel = AsyncMock()
        endpoint, error = self.load_endpoint(AsyncMock(return_value=False), request_cancel, AsyncMock())
        with self.assertRaises(error) as raised:
            await endpoint(SimpleNamespace(thread_id="other-user"), SimpleNamespace(id=5))
        self.assertEqual(raised.exception.status_code, 404)
        request_cancel.assert_not_awaited()

    async def test_endpoint_waits_until_the_execution_acknowledges_cancellation(self):
        phase = AsyncMock(side_effect=["cancel_requested", "cancelled"])
        endpoint, _ = self.load_endpoint(AsyncMock(return_value=True), AsyncMock(return_value=["run"]), phase)
        self.assertEqual(await endpoint(SimpleNamespace(thread_id="mine"), SimpleNamespace(id=5)), {"status": "cancelled"})
        self.assertEqual(phase.await_count, 2)


if __name__ == "__main__":
    unittest.main()
