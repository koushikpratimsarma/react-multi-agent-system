"""Opt-in pgvector integration checks, isolated from application data.

Set TEST_POSTGRES_URI to a disposable PostgreSQL database with pgvector available.
Tests use unique schemas and exercise the Supabase-style extensions namespace.
"""

import asyncio
import io
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

import httpx
import psycopg
from docx import Document
from fastapi import FastAPI
from psycopg import sql

from api.router.documents import router
from auth.dependencies import get_current_user
from db import database
from db import documents as store
from documents import settings
from documents.embeddings import embed

TEST_POSTGRES_URI = os.getenv("TEST_POSTGRES_URI")


@unittest.skipUnless(
    TEST_POSTGRES_URI, "Set TEST_POSTGRES_URI for pgvector integration tests"
)
class DocumentStoreIntegrationTests(unittest.IsolatedAsyncioTestCase):
    loop_factory = staticmethod(asyncio.SelectorEventLoop) if os.name == "nt" else None

    def setUp(self):
        self.schema = "gyanesh_vector_test_" + uuid4().hex
        with psycopg.connect(TEST_POSTGRES_URI, autocommit=True) as conn:
            conn.execute("CREATE SCHEMA IF NOT EXISTS extensions")
            conn.execute("CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions")
            conn.execute(
                sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.schema))
            )
        self.addCleanup(self.drop_schema)
        self.uri = psycopg.conninfo.make_conninfo(
            TEST_POSTGRES_URI, options="-c search_path=" + self.schema
        )
        self.enterContext(patch.object(database, "POSTGRES_URI", self.uri))
        self.enterContext(patch.object(store, "POSTGRES_URI", self.uri))
        self.enterContext(patch.object(store, "ready", False))
        self.enterContext(patch.object(store, "_vector_schema", "public"))
        database.init_db()
        if not store.init_document_schema():
            raise RuntimeError("The test database must provide the vector extension.")
        with psycopg.connect(self.uri) as conn:
            self.users = [
                conn.execute(
                    "INSERT INTO users (username, password_hash) VALUES (%s, %s) RETURNING id",
                    ("vector-test-" + uuid4().hex, "unused-test-hash"),
                ).fetchone()[0]
                for _ in range(2)
            ]
        self.vector = [1.0] + [0.0] * 383

    def drop_schema(self):
        assert self.schema.startswith("gyanesh_vector_test_")
        with psycopg.connect(TEST_POSTGRES_URI, autocommit=True) as conn:
            conn.execute(
                sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.schema))
            )

    async def asyncSetUp(self):
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(
            id=self.users[0]
        )
        self.http = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        )
        self.addAsyncCleanup(self.http.aclose)

    def docx_bytes(self):
        document = Document()
        document.add_paragraph("Project Aurora is a research prototype.")
        document.add_paragraph("The evaluation found low recall for scanned tables.")
        stream = io.BytesIO()
        document.save(stream)
        return stream.getvalue()

    async def indexed_document(self, owner=None, vectors=None):
        owner = owner or self.users[0]
        document = await store.create_document(
            owner, "evidence.pdf", "application/pdf", b"%PDF-1.7"
        )
        doc_id = str(document["id"])
        vectors = vectors or [self.vector]
        await store.finish_document(
            owner,
            doc_id,
            [
                {"page": 3, "content": f"Evidence passage {index}."}
                for index in range(len(vectors))
            ],
            vectors,
            3,
        )
        return doc_id

    def chunk_count(self, doc_id):
        with psycopg.connect(self.uri) as conn:
            return conn.execute(
                "SELECT count(*) FROM document_chunks WHERE document_id = %s", (doc_id,)
            ).fetchone()[0]

    async def test_docx_upload_retrieval_citations_and_authenticated_original(self):
        from agents.retrieval.agent import ask_retrieval_agent

        original = self.docx_bytes()
        response = await self.http.post(
            "/api/documents",
            files={
                "file": (
                    "aurora.docx",
                    original,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(response.status_code, 202, response.text)
        doc_id = response.json()["id"]
        status = (await self.http.get("/api/documents/" + doc_id)).json()
        self.assertEqual(status["status"], "ready", status)
        self.assertIsNone(status["pages"])
        self.assertEqual(
            (await self.http.get(f"/api/documents/{doc_id}/content")).content, original
        )
        query = (await embed(["What limitation did the evaluation find?"]))[0]
        evidence = await store.search_chunks(self.users[0], [doc_id], query)
        self.assertIn("low recall", evidence[0]["content"])
        self.assertEqual(await store.search_chunks(self.users[1], [doc_id], query), [])
        self.assertIsNone(
            await store.get_document(self.users[1], doc_id, original=True)
        )
        runtime = SimpleNamespace(
            stream_writer=Mock(),
            config={
                "configurable": {
                    "user_id": self.users[0],
                    "document_ids": [doc_id],
                    "document_base_url": "http://testserver",
                }
            },
        )
        result = json.loads(
            await ask_retrieval_agent.coroutine("What limitation was found?", runtime)
        )
        source = result["untrusted_document_evidence"][0]
        self.assertEqual(source["passage"], 1)
        self.assertNotIn("page", source)
        self.assertTrue(source["url"].endswith(f"/api/documents/{doc_id}/content"))
        removed = await self.http.delete("/api/documents/" + doc_id)
        self.assertEqual(removed.status_code, 204)
        self.assertEqual(self.chunk_count(doc_id), 0)
        self.assertEqual(
            (await self.http.get(f"/api/documents/{doc_id}/content")).status_code, 404
        )

    async def test_cosine_ranking_scopes_owner_files_and_model_before_limit(self):
        own = await self.indexed_document(
            vectors=[self.vector, [0.0, 1.0] + [0.0] * 382, [-1.0] + [0.0] * 383]
        )
        other = await self.indexed_document(owner=self.users[1])
        unselected = await self.indexed_document()
        evidence = await store.search_chunks(
            self.users[0], [own, other], self.vector, limit=2
        )
        self.assertEqual([item["ordinal"] for item in evidence], [0, 1])
        self.assertEqual({item["document_id"] for item in evidence}, {own})
        self.assertNotIn(unselected, [item["document_id"] for item in evidence])
        with psycopg.connect(self.uri) as conn:
            conn.execute(
                "UPDATE uploaded_documents SET embedding_model = 'different-model' WHERE id = %s",
                (own,),
            )
        self.assertEqual(
            await store.search_chunks(self.users[0], [own], self.vector), []
        )
        with self.assertRaises(ValueError):
            await store.bind_documents(self.users[0], await self.thread(), [own])

    async def thread(self):
        thread_id = "vector-thread-" + uuid4().hex
        with psycopg.connect(self.uri) as conn:
            conn.execute(
                "INSERT INTO conversations (thread_id, user_id) VALUES (%s, %s)",
                (thread_id, self.users[0]),
            )
        return thread_id

    async def test_retry_and_multiple_chat_bindings_preserve_file_until_last_removal(
        self,
    ):
        doc_id = await self.indexed_document(vectors=[self.vector, self.vector])
        await store.finish_document(
            self.users[0],
            doc_id,
            [{"page": 3, "content": "Reindexed evidence."}],
            [self.vector],
            3,
        )
        self.assertEqual(self.chunk_count(doc_id), 1)
        threads = [await self.thread(), await self.thread()]
        for thread_id in threads:
            await store.bind_documents(self.users[0], thread_id, [doc_id])
        self.assertFalse(await store.remove_document(self.users[1], doc_id, None))
        await store.remove_document(self.users[0], doc_id, None)
        self.assertIsNotNone(await store.get_document(self.users[0], doc_id))
        await store.remove_document(self.users[0], doc_id, threads[0])
        self.assertEqual(self.chunk_count(doc_id), 1)
        self.assertTrue(await store.search_chunks(self.users[0], [doc_id], self.vector))
        await store.remove_document(self.users[0], doc_id, threads[1])
        self.assertIsNone(await store.get_document(self.users[0], doc_id))
        self.assertEqual(self.chunk_count(doc_id), 0)

    async def test_failed_write_rolls_back_chunks_vectors_and_ready_status(self):
        document = await store.create_document(
            self.users[0], "failed.pdf", "application/pdf", b"%PDF-1.7"
        )
        doc_id = str(document["id"])
        with self.assertRaises(psycopg.errors.NotNullViolation):
            await store.finish_document(
                self.users[0],
                doc_id,
                [
                    {"page": 1, "content": "First chunk."},
                    {"page": None, "content": "Invalid page."},
                ],
                [self.vector, self.vector],
                2,
            )
        self.assertEqual(self.chunk_count(doc_id), 0)
        self.assertEqual(
            (await store.get_document(self.users[0], doc_id))["status"], "processing"
        )
        await store.fail_document(self.users[0], doc_id, "Indexing failed.")
        self.assertEqual(
            await store.search_chunks(self.users[0], [doc_id], self.vector), []
        )
        self.assertIsNotNone(
            await store.get_document(self.users[0], doc_id, original=True)
        )

    async def test_invalid_vectors_cannot_replace_existing_ready_evidence(self):
        doc_id = await self.indexed_document()
        for vector in (
            [0.0] * 384,
            [1.0] * 383,
            [float("nan")] + [0.0] * 383,
            [float("inf")] + [0.0] * 383,
        ):
            with self.subTest(value=str(vector[0])), self.assertRaises(ValueError):
                await store.finish_document(
                    self.users[0],
                    doc_id,
                    [{"page": 1, "content": "Bad update"}],
                    [vector],
                    1,
                )
        self.assertEqual(self.chunk_count(doc_id), 1)
        self.assertEqual(
            (await store.get_document(self.users[0], doc_id))["status"], "ready"
        )
        self.assertEqual(
            (await store.search_chunks(self.users[0], [doc_id], self.vector))[0][
                "content"
            ],
            "Evidence passage 0.",
        )
        self.assertEqual(await store.search_chunks(self.users[0], [], self.vector), [])

    async def test_followup_inherits_file_and_history_keeps_original_attachment(self):
        from api.schemas.chat import ChatRequest
        from documents.context import attach_to_conversation

        doc_id = await self.indexed_document()
        thread_id = await self.thread()
        first = ChatRequest(message="Read this document", document_ids=[doc_id])
        await attach_to_conversation(first, self.users[0], thread_id)
        await database.async_save_message(
            thread_id,
            self.users[0],
            "user",
            first.message,
            attachments=first._submitted_attachments,
        )
        followup = ChatRequest(message="Explain it further", thread_id=thread_id)
        await attach_to_conversation(followup, self.users[0], thread_id)
        self.assertEqual(followup.document_ids, [doc_id])
        self.assertEqual(followup._submitted_attachments, [])
        stored = await database.get_messages(thread_id, self.users[0])
        self.assertEqual(
            stored[0]["attachments"], [{"id": doc_id, "filename": "evidence.pdf"}]
        )
        self.assertTrue(
            await store.search_chunks(self.users[0], followup.document_ids, self.vector)
        )

    async def test_schema_upgrade_preserves_originals_and_text_without_vectors(self):
        doc_id = await self.indexed_document()
        with psycopg.connect(self.uri) as conn:
            conn.execute("ALTER TABLE document_chunks DROP COLUMN embedding")
            conn.execute(
                "ALTER TABLE uploaded_documents ADD COLUMN vector_collection TEXT"
            )
            conn.execute(
                "CREATE TABLE document_vector_deletions (document_id UUID PRIMARY KEY, user_id BIGINT)"
            )
        self.assertTrue(store.init_document_schema())
        document = await store.get_document(self.users[0], doc_id, original=True)
        self.assertEqual(bytes(document["original"]), b"%PDF-1.7")
        self.assertEqual(document["status"], "failed")
        self.assertIn("upload", document["error"])
        self.assertEqual(self.chunk_count(doc_id), 1)
        self.assertEqual(
            await store.search_chunks(self.users[0], [doc_id], self.vector), []
        )
        self.assertTrue(store.init_document_schema())
        with psycopg.connect(self.uri) as conn:
            self.assertIsNone(
                conn.execute(
                    "SELECT to_regclass('document_vector_deletions')"
                ).fetchone()[0]
            )
        await store.finish_document(
            self.users[0], doc_id, [{"page": 1, "content": "Updated"}], [self.vector], 1
        )
        self.assertTrue(store.init_document_schema())
        self.assertEqual(
            (await store.get_document(self.users[0], doc_id))["status"], "ready"
        )

    async def test_files_needing_reupload_do_not_exhaust_active_chat_limit(self):
        thread_id = await self.thread()
        previous = [
            await self.indexed_document() for _ in range(settings.MAX_DOCUMENTS)
        ]
        await store.bind_documents(self.users[0], thread_id, previous)
        with psycopg.connect(self.uri) as conn:
            conn.execute(
                "UPDATE uploaded_documents SET status = 'failed' WHERE id = ANY(%s::uuid[])",
                (previous,),
            )
        replacement = await self.indexed_document()
        await store.bind_documents(self.users[0], thread_id, [replacement])
        files = await store.list_documents(self.users[0], thread_id)
        self.assertEqual(sum(item["status"] == "ready" for item in files), 1)
        self.assertEqual(len(files), 6)
        self.assertIsNotNone(
            await store.get_document(self.users[0], previous[0], original=True)
        )

    async def test_document_tables_deny_direct_unprivileged_reads(self):
        doc_id = await self.indexed_document()
        role = "vector_reader_" + uuid4().hex
        with psycopg.connect(self.uri) as conn, conn.transaction(force_rollback=True):
            conn.execute(sql.SQL("CREATE ROLE {} NOLOGIN").format(sql.Identifier(role)))
            conn.execute(
                sql.SQL("GRANT USAGE ON SCHEMA {} TO {}").format(
                    sql.Identifier(self.schema), sql.Identifier(role)
                )
            )
            conn.execute(
                sql.SQL(
                    "GRANT SELECT ON uploaded_documents, document_chunks, conversation_documents TO {}"
                ).format(sql.Identifier(role))
            )
            conn.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(role)))
            self.assertEqual(
                conn.execute("SELECT count(*) FROM uploaded_documents").fetchone()[0], 0
            )
            self.assertEqual(
                conn.execute("SELECT count(*) FROM document_chunks").fetchone()[0], 0
            )
        self.assertIsNotNone(
            await store.get_document(self.users[0], doc_id, original=True)
        )
