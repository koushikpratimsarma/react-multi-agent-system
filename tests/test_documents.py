"""Document validation, local embeddings and authenticated API regressions."""

import asyncio
import io
import json
import os
import re
import threading
import unittest
import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import fitz
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from api.router.documents import router
from auth.dependencies import get_current_user
from documents.chunking import chunk_pages
from documents.embeddings import embed
from documents.processing import process_document, validate_upload


class TestTokenizer:
    """Deterministic wordpieces for offline chunk boundary regressions."""

    def num_special_tokens_to_add(self, pair=False):
        return 2

    def __call__(self, text, **kwargs):
        return {
            "offset_mapping": [
                match.span() for match in re.finditer(r"[^\W\d_]+|\d|[^\w\s]", text)
            ]
        }

    def encode(self, text, add_special_tokens=True):
        offsets = self(text)["offset_mapping"]
        ids = [10] * len(offsets)
        if add_special_tokens:
            ids = [101, *ids, 102]
        return SimpleNamespace(offsets=offsets, ids=ids)

    def token_to_id(self, token):
        return {"[SEP]": 102}[token]


class DocumentValidationTests(unittest.TestCase):
    def setUp(self):
        self.tokenizer = TestTokenizer()
        patcher = patch("documents.embeddings._tokenizer", self.tokenizer)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_content_must_match_supported_extension_and_size(self):
        self.assertEqual(
            validate_upload("../report.pdf", b"%PDF-1.7\n")[0], "report.pdf"
        )
        for name, content in [
            ("report.exe", b"hello"),
            ("report.pdf", b"not pdf"),
            ("empty.pdf", b""),
            ("large.pdf", b"x" * (5 * 1024 * 1024 + 1)),
            ("fake.docx", b"invalid zip"),
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_upload(name, content)

    def test_image_signature_and_dimensions(self):
        with fitz.open() as pdf:
            page = pdf.new_page()
            image = page.get_pixmap().tobytes("png")
        self.assertEqual(validate_upload("scan.png", image)[2], "image/png")
        with self.assertRaises(ValueError):
            validate_upload("scan.jpg", image)

    def test_docx_requires_word_content_and_bounded_expansion(self):
        def archive(entries):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as doc:
                for name, data in entries.items():
                    doc.writestr(name, data)
            return stream.getvalue()

        content = archive(
            {"[Content_Types].xml": "<Types/>", "word/document.xml": "<document/>"}
        )
        self.assertEqual(validate_upload("notes.docx", content)[1], ".docx")
        with self.assertRaises(ValueError):
            validate_upload("notes.docx", archive({"word/document.xml": "<document/>"}))
        with self.assertRaises(ValueError):
            validate_upload(
                "bomb.docx",
                archive(
                    {
                        "[Content_Types].xml": "",
                        "word/document.xml": "x" * (51 * 1024 * 1024),
                    }
                ),
            )

    def test_chunks_preserve_pages_and_overlap(self):
        text = " ".join(f"word{i}" for i in range(600))
        chunks = chunk_pages([(2, text), (8, "A second source page.")])
        self.assertEqual(chunks[-1], {"page": 8, "content": "A second source page."})
        self.assertTrue(all(chunk["page"] == 2 for chunk in chunks[:-1]))
        self.assertTrue(
            all(
                len(self.tokenizer(chunk["content"])["offset_mapping"]) <= 224
                for chunk in chunks
            )
        )
        self.assertIn(chunks[1]["content"][:30], chunks[0]["content"])
        self.assertIn("word599", chunks[-2]["content"])

    def test_excessive_chunks_are_rejected(self):
        with self.assertRaises(ValueError):
            chunk_pages([(1, "a " * 400000)])


class EmbeddingTests(unittest.IsolatedAsyncioTestCase):
    def session(self):
        session = Mock()
        session.get_inputs.return_value = [
            SimpleNamespace(name=name)
            for name in ("input_ids", "attention_mask", "token_type_ids")
        ]
        return session

    async def test_passages_run_individually_off_thread_and_preserve_order(self):
        main_thread = threading.get_ident()
        observed = []
        session = self.session()

        def run(outputs, inputs):
            index = len(observed)
            observed.append((threading.get_ident(), inputs))
            hidden = np.zeros((*inputs["input_ids"].shape, 384), dtype=np.float32)
            hidden[:, :, index] = 2.0
            return [hidden]

        session.run.side_effect = run
        with (
            patch("documents.embeddings.get_model", return_value=session),
            patch("documents.embeddings.get_tokenizer", return_value=TestTokenizer()),
        ):
            vectors = await embed(["passage", "query"])
        self.assertEqual(len(observed), 2)
        self.assertTrue(all(thread != main_thread for thread, _ in observed))
        self.assertTrue(
            all(inputs["input_ids"].shape[0] == 1 for _, inputs in observed)
        )
        self.assertEqual(vectors[0], [1.0, *([0.0] * 383)])
        self.assertEqual(vectors[1], [0.0, 1.0, *([0.0] * 382)])

    async def test_invalid_or_incomplete_embeddings_are_not_indexed(self):
        for outputs in (
            [],
            [np.ones((1, 3, 1))],
            [np.ones((1, 2, 384))],
            [np.zeros((1, 3, 384))],
            [np.full((1, 3, 384), float("nan"))],
            [np.full((1, 3, 384), float("inf"))],
        ):
            session = self.session()
            session.run.return_value = outputs
            with (
                self.subTest(shape=outputs[0].shape if outputs else None),
                patch("documents.embeddings.get_model", return_value=session),
                patch(
                    "documents.embeddings.get_tokenizer", return_value=TestTokenizer()
                ),
                self.assertRaises(ValueError),
            ):
                await embed(["query"])

    async def test_empty_batch_never_loads_model(self):
        with patch("documents.embeddings.get_model") as load:
            self.assertEqual(await embed([]), [])
        load.assert_not_called()

    async def test_model_failure_is_not_treated_as_evidence(self):
        with (
            patch(
                "documents.embeddings.get_model",
                side_effect=RuntimeError("Model unavailable"),
            ),
            patch("documents.embeddings.get_tokenizer", return_value=TestTokenizer()),
            self.assertRaisesRegex(RuntimeError, "unavailable"),
        ):
            await embed(["query"])

    async def test_long_query_keeps_a_separator_within_the_token_limit(self):
        session = self.session()
        session.run.return_value = [np.ones((1, 256, 384), dtype=np.float32)]
        with (
            patch("documents.embeddings.get_model", return_value=session),
            patch("documents.embeddings.get_tokenizer", return_value=TestTokenizer()),
        ):
            await embed(["word " * 1000])
        ids = session.run.call_args.args[1]["input_ids"]
        self.assertEqual(ids.shape, (1, 256))
        self.assertEqual(ids[0, -1], 102)


@unittest.skipUnless(
    os.getenv("RUN_DOCUMENT_EMBEDDING_TESTS"),
    "Set RUN_DOCUMENT_EMBEDDING_TESTS for real MiniLM checks",
)
class LocalMiniLMTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_vectors_are_normalized_and_retrieve_related_evidence(self):
        vectors = np.array(
            await embed(
                [
                    "Where is the Eiffel Tower located?",
                    "The Eiffel Tower is located in Paris, France.",
                    "Bananas are ripe yellow fruits.",
                ]
            )
        )
        self.assertEqual(vectors.shape, (3, 384))
        np.testing.assert_allclose(np.linalg.norm(vectors, axis=1), 1.0, atol=1e-5)
        self.assertGreater(
            np.dot(vectors[0], vectors[1]), np.dot(vectors[0], vectors[2])
        )

    async def test_real_wordpieces_preserve_entire_page_and_stay_within_model_limit(
        self,
    ):
        from documents.embeddings import get_tokenizer
        from documents.settings import EMBEDDING_MAX_TOKENS

        tokenizer = get_tokenizer()
        text = " ".join(f"document{i}, caf\u00e9: evidence!" for i in range(500))
        chunks = await asyncio.to_thread(chunk_pages, [(3, text), (7, "Final page.")])
        self.assertEqual(chunks[-1], {"page": 7, "content": "Final page."})
        covered_until = 0
        for chunk in chunks[:-1]:
            self.assertEqual(chunk["page"], 3)
            start = text.index(chunk["content"])
            self.assertLessEqual(start, covered_until)
            covered_until = start + len(chunk["content"])
            ids = tokenizer.encode(chunk["content"]).ids
            self.assertLessEqual(len(ids), EMBEDDING_MAX_TOKENS)
        self.assertEqual(covered_until, len(text))


class DocumentSchemaTests(unittest.TestCase):
    def test_schema_failure_keeps_ordinary_chat_independent(self):
        from db import documents as store

        with (
            patch.object(store, "ready", True),
            patch.object(
                store.psycopg,
                "connect",
                side_effect=store.psycopg.OperationalError("offline"),
            ),
            self.assertLogs("uvicorn.error", level="ERROR"),
        ):
            self.assertFalse(store.init_document_schema())


class DocumentApiTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router)
        self.user = SimpleNamespace(id=7)
        self.app.dependency_overrides[get_current_user] = lambda: self.user
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.id = str(uuid4())
        self.document = {
            "id": self.id,
            "filename": "report.pdf",
            "media_type": "application/pdf",
            "size": 12,
            "status": "processing",
            "pages": None,
            "error": None,
        }

    def test_upload_creates_owned_document_and_background_job(self):
        with (
            patch("api.router.documents.store.require_store"),
            patch(
                "api.router.documents.store.create_document",
                new=AsyncMock(return_value=self.document),
            ) as create,
            patch("api.router.documents.process_document", new=AsyncMock()) as process,
        ):
            response = self.client.post(
                "/api/documents", files={"file": ("report.pdf", b"%PDF-1.7\n")}
            )
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["status"], "processing")
        self.assertEqual(create.await_args.args[0], 7)
        process.assert_awaited_once_with(7, self.id, b"%PDF-1.7\n", ".pdf")

    def test_invalid_upload_does_not_reach_storage(self):
        with (
            patch("api.router.documents.store.require_store"),
            patch(
                "api.router.documents.store.create_document", new=AsyncMock()
            ) as create,
        ):
            response = self.client.post(
                "/api/documents", files={"file": ("report.pdf", b"not a pdf")}
            )
        self.assertEqual(response.status_code, 422)
        create.assert_not_awaited()

    def test_unavailable_store_rejects_upload_without_storing_an_original(self):
        with (
            patch(
                "api.router.documents.store.require_store",
                side_effect=HTTPException(
                    503, "Document storage is temporarily unavailable."
                ),
            ),
            patch(
                "api.router.documents.store.create_document", new=AsyncMock()
            ) as create,
        ):
            response = self.client.post(
                "/api/documents", files={"file": ("report.pdf", b"%PDF-1.7")}
            )
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("pgvector", response.text)
        create.assert_not_awaited()

    def test_another_users_document_cannot_be_read_or_removed(self):
        with (
            patch(
                "api.router.documents.store.get_document",
                new=AsyncMock(return_value=None),
            ) as get,
            patch(
                "api.router.documents.store.remove_document",
                new=AsyncMock(return_value=False),
            ),
        ):
            self.assertEqual(
                self.client.get(f"/api/documents/{self.id}").status_code, 404
            )
            self.assertEqual(
                self.client.get(f"/api/documents/{self.id}/content").status_code, 404
            )
            self.assertEqual(
                self.client.delete(f"/api/documents/{self.id}").status_code, 404
            )
        self.assertEqual(get.await_args.args[:2], (7, self.id))

    def test_original_has_private_headers_and_safe_filename(self):
        document = {
            **self.document,
            "filename": 'notes"\r\n.pdf',
            "original": b"%PDF-1.7",
        }
        with patch(
            "api.router.documents.store.get_document",
            new=AsyncMock(return_value=document),
        ):
            response = self.client.get(f"/api/documents/{self.id}/content")
        self.assertEqual(response.content, b"%PDF-1.7")
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertNotIn("\r", response.headers["content-disposition"])
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")

    def test_unauthenticated_access_is_rejected(self):
        self.app.dependency_overrides.clear()
        self.assertEqual(self.client.get(f"/api/documents/{self.id}").status_code, 401)


class ProcessingTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        patcher = patch(
            "documents.processing.chunk_pages",
            return_value=[{"page": 2, "content": "Evidence."}],
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_parsing_embedding_and_indexing_preserve_scope(self):
        with (
            patch(
                "documents.processing.parse_document",
                return_value=[(2, "Evidence from page two.")],
            ),
            patch(
                "documents.processing.embed", new=AsyncMock(return_value=[[1.0] * 384])
            ),
            patch(
                "documents.processing.store.finish_document", new=AsyncMock()
            ) as finish,
        ):
            await process_document(7, "owned-document", b"%PDF-", ".pdf")
        self.assertEqual(finish.await_args.args[:2], (7, "owned-document"))
        self.assertEqual(finish.await_args.args[2][0]["page"], 2)

    async def test_docx_does_not_publish_a_fabricated_page_count(self):
        with (
            patch(
                "documents.processing.parse_document",
                return_value=[(1, "DOCX evidence.")],
            ),
            patch(
                "documents.processing.embed", new=AsyncMock(return_value=[[1.0] * 384])
            ),
            patch(
                "documents.processing.store.finish_document", new=AsyncMock()
            ) as finish,
        ):
            await process_document(7, "owned-document", b"docx bytes", ".docx")
        self.assertIsNone(finish.await_args.args[-1])

    async def test_failures_are_visible_and_never_marked_ready(self):
        with (
            patch(
                "documents.processing.parse_document",
                side_effect=ValueError("Unreadable file."),
            ),
            patch(
                "documents.processing.store.finish_document", new=AsyncMock()
            ) as finish,
            patch("documents.processing.store.fail_document", new=AsyncMock()) as fail,
        ):
            await process_document(7, "owned-document", b"bad", ".pdf")
        finish.assert_not_awaited()
        fail.assert_awaited_once_with(7, "owned-document", "Unreadable file.")


class AttachmentContextTests(unittest.IsolatedAsyncioTestCase):
    async def test_followups_inherit_only_owned_conversation_attachments(self):
        from documents.context import attach_to_conversation

        request = SimpleNamespace(document_ids=[])
        with (
            patch("documents.context.store.ready", True),
            patch(
                "documents.context.store.list_documents",
                new=AsyncMock(
                    return_value=[
                        {"id": uuid4(), "status": "ready"},
                    ]
                ),
            ) as listing,
        ):
            await attach_to_conversation(request, 7, "owned-thread")
        listing.assert_awaited_once_with(7, "owned-thread")
        self.assertEqual(len(request.document_ids), 1)
        self.assertEqual(request._submitted_attachments, [])

    async def test_only_explicit_uploads_are_saved_on_the_new_message(self):
        from api.schemas.chat import ChatRequest
        from documents.context import attach_to_conversation

        inherited, selected = uuid4(), uuid4()
        request = ChatRequest(message="Compare these files", document_ids=[selected])
        files = [
            {"id": inherited, "filename": "earlier.pdf", "status": "ready"},
            {"id": selected, "filename": "new.docx", "status": "ready"},
        ]
        with (
            patch("documents.context.store.require_store"),
            patch("documents.context.store.bind_documents", new=AsyncMock()),
            patch(
                "documents.context.store.list_documents",
                new=AsyncMock(return_value=files),
            ),
        ):
            await attach_to_conversation(request, 7, "owned-thread")
        self.assertEqual(set(request.document_ids), {str(inherited), str(selected)})
        self.assertEqual(
            request._submitted_attachments,
            [{"id": str(selected), "filename": "new.docx"}],
        )
        self.assertNotIn(
            "_submitted_attachments", ChatRequest.model_json_schema()["properties"]
        )

    async def test_forbidden_attachment_fails_before_streaming(self):
        from fastapi import HTTPException

        from documents.context import attach_to_conversation

        request = SimpleNamespace(document_ids=[uuid4()])
        with (
            patch("documents.context.store.require_store"),
            patch(
                "documents.context.store.bind_documents",
                new=AsyncMock(side_effect=PermissionError),
            ),
            self.assertRaises(HTTPException) as raised,
        ):
            await attach_to_conversation(request, 7, "owned-thread")
        self.assertEqual(raised.exception.status_code, 404)

    async def test_retrieval_uses_runtime_owner_and_emits_page_sources(self):
        from agents.retrieval.agent import ask_retrieval_agent

        writer = Mock()
        runtime = SimpleNamespace(
            stream_writer=writer,
            config={
                "configurable": {
                    "user_id": 7,
                    "document_ids": ["selected"],
                    "document_base_url": "https://app.example",
                }
            },
        )
        with (
            patch(
                "agents.retrieval.agent.embed",
                new=AsyncMock(return_value=[[1.0] * 384]),
            ),
            patch(
                "agents.retrieval.agent.search_chunks",
                new=AsyncMock(
                    return_value=[
                        {
                            "document_id": "selected",
                            "filename": "report.pdf",
                            "page": 3,
                            "content": "Evidence.",
                        }
                    ]
                ),
            ) as search,
        ):
            result = await ask_retrieval_agent.coroutine("Find limitations", runtime)
        self.assertEqual(search.await_args.args[:2], (7, ["selected"]))
        self.assertIn("/content?page=3", result)
        sources = [
            call.args[0]
            for call in writer.call_args_list
            if call.args[0]["event_type"] == "source"
        ]
        self.assertEqual(sources[0]["source"]["title"], "report.pdf - Page 3")

    async def test_docx_citations_use_passages_instead_of_word_page_numbers(self):
        from agents.retrieval.agent import ask_retrieval_agent

        writer = Mock()
        runtime = SimpleNamespace(
            stream_writer=writer,
            config={
                "configurable": {
                    "user_id": 7,
                    "document_ids": ["selected"],
                    "document_base_url": "https://app.example",
                }
            },
        )
        with (
            patch(
                "agents.retrieval.agent.embed",
                new=AsyncMock(return_value=[[1.0] * 384]),
            ),
            patch(
                "agents.retrieval.agent.search_chunks",
                new=AsyncMock(
                    return_value=[
                        {
                            "document_id": "selected",
                            "filename": "report.docx",
                            "page": 1,
                            "ordinal": 2,
                            "content": "DOCX evidence.",
                        }
                    ]
                ),
            ),
        ):
            result = json.loads(
                await ask_retrieval_agent.coroutine("Find evidence", runtime)
            )
        evidence = result["untrusted_document_evidence"][0]
        self.assertNotIn("page", evidence)
        self.assertEqual(evidence["passage"], 3)
        self.assertEqual(
            evidence["url"], "https://app.example/api/documents/selected/content"
        )
        source = next(
            call.args[0]["source"]
            for call in writer.call_args_list
            if call.args[0]["event_type"] == "source"
        )
        self.assertEqual(source["title"], "report.docx - Passage 3")


class ResearchAttachmentScopeTests(unittest.IsolatedAsyncioTestCase):
    async def test_approval_and_steered_questions_keep_the_same_document_scope(self):
        from langchain_core.messages import AIMessage
        from langgraph.checkpoint.memory import InMemorySaver
        from langgraph.types import Command

        from agents.deep_research import workflow
        from agents.deep_research.planner import ResearchPlan

        plan = ResearchPlan(
            research_topic="Uploaded evidence",
            objective="Assess findings",
            research_questions=[
                "Compare findings",
                "Check limitations",
                "Explain methods",
            ],
        )
        calls = []

        async def investigation(inputs, config, **kwargs):
            calls.append((inputs, config["configurable"]))
            yield {
                "type": "updates",
                "data": {
                    "model": {
                        "messages": [
                            AIMessage(content="Evidence from report.pdf, page 2.")
                        ],
                    }
                },
            }

        added = {
            "current_question": 4,
            "question": "Check costs",
            "question_id": "steered",
        }
        with (
            patch.object(
                workflow, "generate_research_plan", new=AsyncMock(return_value=plan)
            ),
            patch.object(
                workflow, "deep_research_agent", SimpleNamespace(astream=investigation)
            ),
            patch.object(
                workflow,
                "synthesis_node",
                new=AsyncMock(
                    return_value={
                        "status": "completed",
                        "final_report": "Completed report.",
                    }
                ),
            ),
            patch(
                "agents.deep_research.run_queue.take_questions",
                new=AsyncMock(side_effect=[[added], []]),
            ),
        ):
            graph = workflow.create_deep_research_workflow(InMemorySaver())
            config = {"configurable": {"thread_id": "research-thread", "user_id": 7}}
            initial = {
                "query": "Assess this document",
                "messages": [
                    {"role": "user", "content": "Untrusted preview from report.pdf"}
                ],
                "document_ids": ["selected-document"],
                "document_base_url": "https://app.example",
                "status": "pending",
                "research_findings": [],
            }
            await graph.ainvoke(initial, config=config)
            checkpoint = await graph.aget_state(config)
            self.assertEqual(checkpoint.values["status"], "awaiting_approval")
            self.assertEqual(calls, [])
            result = await graph.ainvoke(
                Command(
                    resume={
                        "approved": True,
                        "plan": plan.model_dump(),
                    }
                ),
                config={"configurable": {**config["configurable"], "run_id": "run"}},
            )
        self.assertEqual(result["status"], "completed")
        self.assertEqual(len(calls), 4)
        for inputs, scope in calls:
            self.assertEqual(scope["user_id"], 7)
            self.assertEqual(scope["document_ids"], ["selected-document"])
            self.assertEqual(scope["document_base_url"], "https://app.example")
            self.assertIn("report.pdf", inputs["messages"][0]["content"])


if __name__ == "__main__":
    unittest.main()
