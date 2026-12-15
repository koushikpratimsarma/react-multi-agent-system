"""Paragraph attribution keeps real source provenance through research synthesis."""

import ast
import json
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from agents.citation_policy import retrieved_source


def load_nodes(provider, events):
    tree = ast.parse(
        Path("agents/deep_research/workflow.py").read_text(encoding="utf-8")
    )
    names = {"research_execution_node", "synthesis_node", "emit_tool_events"}
    namespace = {
        "DeepResearchState": dict,
        "json": json,
        "model": provider,
        "deep_research_agent": provider,
        "get_stream_writer": lambda: events.append,
    }
    # Execute only fixed repository nodes to avoid provider/database initialization.
    exec(  # noqa: S102
        compile(
            ast.Module(
                body=[node for node in tree.body if getattr(node, "name", "") in names],
                type_ignores=[],
            ),
            "workflow.py",
            "exec",
        ),
        namespace,
    )
    return SimpleNamespace(**namespace)


class SourceRecordTests(unittest.TestCase):
    def test_preserves_exact_document_page_and_excludes_internal_fields(self):
        url = "https://app.example/api/documents/owned/content?page=4"
        result = retrieved_source(
            {
                "event_type": "source",
                "source": {
                    "url": url,
                    "title": "report.pdf - Page 4",
                    "snippet": "Evidence.",
                    "api_key": "internal-config",
                    "raw": "internal event",
                },
            }
        )
        self.assertEqual(
            result, {"url": url, "title": "report.pdf - Page 4", "snippet": "Evidence."}
        )

    def test_rejects_missing_unsafe_and_credential_bearing_urls(self):
        for url in (
            None,
            "javascript:alert(1)",
            "/relative",
            "https://token:secret@example.org",
        ):
            with self.subTest(url=url):
                self.assertIsNone(
                    retrieved_source({"event_type": "source", "source": {"url": url}})
                )
        self.assertIsNone(
            retrieved_source(
                {
                    "event_type": "tool_complete",
                    "source": {"url": "https://example.org"},
                }
            )
        )


class ParagraphCitationFlowTests(unittest.IsolatedAsyncioTestCase):
    async def test_synthesis_receives_sources_from_each_question_and_keeps_inline_links(
        self,
    ):
        sources = [
            {
                "url": "https://example.org/evidence",
                "title": "Primary evidence",
                "snippet": "A documented result.",
            },
            {
                "url": "https://app.example/api/documents/owned/content?page=2",
                "title": "notes.pdf - Page 2",
            },
        ]

        async def investigate(*args, **kwargs):
            for source in [*sources, sources[0]]:
                yield {
                    "type": "custom",
                    "data": {"event_type": "source", "source": source},
                }
            yield {
                "type": "custom",
                "data": {
                    "event_type": "tool_complete",
                    "url": "https://unrelated.example",
                },
            }
            yield {
                "type": "updates",
                "data": {
                    "model": {
                        "messages": [
                            SimpleNamespace(
                                type="ai",
                                tool_calls=[],
                                content="Finding from [Primary evidence](https://example.org/evidence).",
                            ),
                        ]
                    }
                },
            }

        captured = []
        report = (
            "A documented result. [Primary evidence](https://example.org/evidence)\n\n"
            "A file-specific result. [notes.pdf, page 2](https://app.example/api/documents/owned/content?page=2)"
        )

        async def synthesize(messages):
            captured.extend(messages)
            yield SimpleNamespace(content=report)

        provider = SimpleNamespace(astream=investigate)
        nodes = load_nodes(provider, [])
        plan = {
            "research_topic": "Evidence",
            "objective": "Compare",
            "research_questions": ["Check the evidence"],
        }
        queue = SimpleNamespace(take_questions=AsyncMock(return_value=[]))
        with patch.dict("sys.modules", {"agents.deep_research.run_queue": queue}):
            result = await nodes.research_execution_node(
                {"approved_plan": plan}, {"configurable": {"user_id": 7}}
            )
        self.assertEqual(result["research_findings"][0]["sources"], sources)
        provider.astream = synthesize
        final = await nodes.synthesis_node({**result, "approved_plan": plan})
        self.assertEqual(final["final_report"], report)
        self.assertIn(json.dumps(sources[1]["url"]), captured[1]["content"])
        self.assertNotIn("unrelated.example", captured[1]["content"])
        self.assertIn("every factual paragraph", captured[0]["content"])
        self.assertIn("Never invent", captured[0]["content"])


if __name__ == "__main__":
    unittest.main()
