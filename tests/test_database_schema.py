"""PostgreSQL schema regressions.

Set TEST_POSTGRES_URI to an explicitly selected test database. Each test uses a
unique schema, removed afterward; no application schema or provider is accessed.
"""
import asyncio
import importlib.util
import os
from pathlib import Path
import sys
from types import ModuleType
import unittest
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb


TEST_POSTGRES_URI = os.environ.get("TEST_POSTGRES_URI")


@unittest.skipUnless(TEST_POSTGRES_URI, "Set TEST_POSTGRES_URI for PostgreSQL integration tests")
class DatabaseSchemaTests(unittest.IsolatedAsyncioTestCase):
    if sys.platform == "win32":
        # Psycopg async connections require a selector loop on Windows.
        loop_factory = asyncio.SelectorEventLoop

    def setUp(self):
        self.schema = "gyanesh_schema_test_" + uuid4().hex
        self.connection = psycopg.connect(TEST_POSTGRES_URI, autocommit=True)
        self.addCleanup(self.connection.close)
        self.connection.execute(
            sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.schema))
        )
        self.addCleanup(
            self.connection.execute,
            sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.schema)),
        )
        self.uri = psycopg.conninfo.make_conninfo(
            TEST_POSTGRES_URI, options="-c search_path=" + self.schema
        )
        config = ModuleType("config")
        config.POSTGRES_URI = self.uri
        source = Path(__file__).resolve().parents[1] / "db/database.py"
        spec = importlib.util.spec_from_file_location("database_schema_under_test", source)
        self.database = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"config": config}):
            spec.loader.exec_module(self.database)

    def seed_conversation(self):
        with psycopg.connect(self.uri) as connection:
            user_id = connection.execute(
                "INSERT INTO users (username, password_hash) VALUES (%s, %s) RETURNING id",
                ("schema-test-user", "unused-test-hash"),
            ).fetchone()[0]
            connection.execute(
                "INSERT INTO conversations (thread_id, user_id) VALUES (%s, %s)",
                ("test-thread", user_id),
            )
        return user_id

    def create_legacy_messages(self, with_activity=False):
        activity = ", activity JSONB" if with_activity else ""
        with psycopg.connect(self.uri) as connection:
            connection.execute(
                "CREATE TABLE chat_messages ("
                "id BIGSERIAL PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL, "
                "agent_name TEXT, content TEXT NOT NULL, "
                "created_at TIMESTAMPTZ NOT NULL DEFAULT now()" + activity + ")"
            )

    async def test_user_lookup_preserves_case_distinct_legacy_accounts(self):
        self.database.init_db()
        with psycopg.connect(self.uri) as connection:
            rows = connection.execute(
                "INSERT INTO users (username, password_hash) VALUES "
                "('Alice', 'first-account'), ('alice', 'second-account'), "
                "('Bob', 'unique-account') RETURNING id, username"
            ).fetchall()
        identifiers = {name: identifier for identifier, name in rows}
        for name in ("Alice", "alice"):
            self.assertEqual(self.database.get_user(name)["id"], identifiers[name])
        self.assertIsNone(self.database.get_user("ALICE"))
        self.assertEqual(self.database.get_user("bOB")["id"], identifiers["Bob"])
        self.assertIsNone(self.database.get_user("missing"))

    async def test_fresh_database_saves_defaults_and_research_metadata(self):
        self.database.init_db()
        user_id = self.seed_conversation()
        self.database.save_message("test-thread", "user", "Original question")
        activity = [{"event": "research_completed"}]
        sources = [{"url": "https://example.org/evidence", "title": "Evidence"}]
        await self.database.async_save_message(
            "test-thread", user_id, "assistant", "Research report",
            agent_name="deep_research_report", activity=activity, sources=sources,
        )
        messages = await self.database.get_messages("test-thread", user_id)
        by_content = {message["content"]: message for message in messages}
        self.assertEqual(by_content["Original question"]["activity"], [])
        self.assertEqual(by_content["Original question"]["sources"], [])
        self.assertEqual(by_content["Original question"]["attachments"], [])
        attachments = [{"id": str(uuid4()), "filename": "evidence.pdf"}]
        await self.database.async_save_message(
            "test-thread", user_id, "user", "Read this document", attachments=attachments,
        )
        stored = await self.database.get_messages("test-thread", user_id)
        self.assertEqual(next(item for item in stored if item["content"] == "Read this document")["attachments"], attachments)
        self.assertEqual(by_content["Research report"]["activity"], activity)
        self.assertEqual(by_content["Research report"]["sources"], sources)

    async def test_legacy_database_is_upgraded_without_losing_messages(self):
        self.create_legacy_messages()
        with psycopg.connect(self.uri) as connection:
            connection.execute(
                "INSERT INTO chat_messages (thread_id, role, content) VALUES (%s, %s, %s)",
                ("test-thread", "user", "Preserve this message"),
            )
        self.database.init_db()
        self.database.init_db()
        user_id = self.seed_conversation()
        messages = await self.database.get_messages("test-thread", user_id)
        self.assertEqual(len(messages), 1)
        self.assertEqual(messages[0]["content"], "Preserve this message")
        self.assertEqual(messages[0]["activity"], [])
        self.assertEqual(messages[0]["sources"], [])
        self.assertEqual(messages[0]["attachments"], [])
        await self.database.async_save_message(
            "test-thread", user_id, "assistant", "Works after upgrade"
        )
        self.assertEqual(len(await self.database.get_messages("test-thread", user_id)), 2)

    async def test_blocked_startup_fails_instead_of_waiting_indefinitely(self):
        self.database.init_db()
        with psycopg.connect(self.uri) as blocker:
            blocker.execute("LOCK TABLE chat_messages IN ACCESS SHARE MODE")
            with self.assertRaises(psycopg.errors.LockNotAvailable):
                await asyncio.wait_for(
                    asyncio.to_thread(self.database.init_db), timeout=20
                )
        # A failed migration releases its transaction and allows the next startup.
        self.database.init_db()

    async def test_partial_upgrade_and_repeated_startup_preserve_metadata(self):
        self.create_legacy_messages(with_activity=True)
        activity = [{"event": "already_saved"}]
        with psycopg.connect(self.uri) as connection:
            connection.execute(
                "INSERT INTO chat_messages (thread_id, role, content, activity) "
                "VALUES (%s, %s, %s, %s)",
                ("test-thread", "assistant", "Existing answer", Jsonb(activity)),
            )
        self.database.init_db()
        user_id = self.seed_conversation()
        sources = [{"url": "https://example.org/preserved"}]
        await self.database.async_save_message(
            "test-thread", user_id, "assistant", "New report", sources=sources
        )
        self.database.init_db()
        messages = await self.database.get_messages("test-thread", user_id)
        by_content = {message["content"]: message for message in messages}
        self.assertEqual(by_content["Existing answer"]["activity"], activity)
        self.assertEqual(by_content["Existing answer"]["sources"], [])
        self.assertEqual(by_content["New report"]["sources"], sources)


if __name__ == "__main__":
    unittest.main()
