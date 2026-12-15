"""Qdrant scoping, idempotency and collection compatibility checks."""

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from qdrant_client import AsyncQdrantClient, models

from documents import settings, vector_store


class CollectionInitializationTests(unittest.IsolatedAsyncioTestCase):
    async def test_creates_cosine_collection_and_filter_indexes_once(self):
        client = SimpleNamespace(
            collection_exists=AsyncMock(return_value=False),
            create_collection=AsyncMock(),
            get_collection=AsyncMock(
                return_value=SimpleNamespace(
                    config=SimpleNamespace(
                        params=SimpleNamespace(
                            vectors=models.VectorParams(
                                size=384,
                                distance=models.Distance.COSINE,
                            )
                        )
                    ),
                    payload_schema={},
                )
            ),
            create_payload_index=AsyncMock(),
            close=AsyncMock(),
        )
        with (
            patch.object(vector_store, "_client", None),
            patch.object(
                vector_store, "AsyncQdrantClient", return_value=client
            ) as constructor,
        ):
            self.assertIs(await vector_store.get_client(), client)
            self.assertIs(await vector_store.get_client(), client)
            constructor.assert_called_once()
            params = client.create_collection.await_args.kwargs["vectors_config"]
            self.assertEqual(params.size, 384)
            self.assertEqual(params.distance, models.Distance.COSINE)
            self.assertEqual(
                {call.args[1] for call in client.create_payload_index.await_args_list},
                {"user_id", "document_id", "embedding_model"},
            )
            await vector_store.close()
        client.close.assert_awaited_once()

    async def test_incompatible_collection_is_preserved(self):
        client = SimpleNamespace(
            collection_exists=AsyncMock(return_value=True),
            create_collection=AsyncMock(),
            get_collection=AsyncMock(
                return_value=SimpleNamespace(
                    config=SimpleNamespace(
                        params=SimpleNamespace(
                            vectors=models.VectorParams(
                                size=1024,
                                distance=models.Distance.COSINE,
                            )
                        )
                    ),
                    payload_schema={},
                )
            ),
            close=AsyncMock(),
        )
        with (
            patch.object(vector_store, "_client", None),
            patch.object(vector_store, "AsyncQdrantClient", return_value=client),
            self.assertRaisesRegex(ValueError, "384"),
        ):
            await vector_store.get_client()
        client.create_collection.assert_not_awaited()
        client.close.assert_awaited_once()


class ScopedVectorTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncQdrantClient(":memory:")
        self.patcher = patch.object(vector_store, "_client", self.client)
        self.patcher.start()
        await self.client.create_collection(
            settings.QDRANT_COLLECTION,
            vectors_config=models.VectorParams(
                size=384, distance=models.Distance.COSINE
            ),
        )
        self.vector = [1.0] + [0.0] * 383
        self.own, self.other, self.unselected = (str(uuid4()) for _ in range(3))

    async def asyncTearDown(self):
        self.patcher.stop()
        await self.client.close()

    async def test_search_requires_owner_selected_document_and_embedding_model(self):
        await vector_store.index_document(7, self.own, [self.vector])
        await vector_store.index_document(8, self.other, [self.vector])
        await vector_store.index_document(7, self.unselected, [self.vector])
        result = await vector_store.search(7, [self.own, self.other], self.vector, 8)
        self.assertEqual(result, [vector_store.chunk_id(self.own, 0)])
        await self.client.set_payload(
            settings.QDRANT_COLLECTION,
            payload={"embedding_model": "another-model"},
            points=result,
            wait=True,
        )
        self.assertEqual(await vector_store.search(7, [self.own], self.vector, 8), [])

    async def test_retry_replaces_points_without_duplicates_or_old_tail(self):
        await vector_store.index_document(7, self.own, [self.vector, self.vector])
        first_id = vector_store.chunk_id(self.own, 0)
        await vector_store.index_document(7, self.own, [self.vector])
        self.assertEqual((await self.client.count(settings.QDRANT_COLLECTION)).count, 1)
        self.assertEqual(
            await vector_store.search(7, [self.own], self.vector, 8), [first_id]
        )

    async def test_deletion_cannot_remove_another_owners_points(self):
        await vector_store.index_document(8, self.other, [self.vector])
        await vector_store.delete_document(7, self.other)
        self.assertEqual((await self.client.count(settings.QDRANT_COLLECTION)).count, 1)
        await vector_store.delete_document(8, self.other)
        self.assertEqual((await self.client.count(settings.QDRANT_COLLECTION)).count, 0)

    async def test_empty_scope_does_not_issue_a_vector_search(self):
        with patch.object(self.client, "query_points", new=AsyncMock()) as query:
            self.assertEqual(await vector_store.search(7, [], self.vector, 8), [])
        query.assert_not_awaited()


class ApplicationLifetimeTests(unittest.IsolatedAsyncioTestCase):
    async def test_qdrant_outage_leaves_api_available_and_closes_client(self):
        from api.main import lifespan

        with (
            patch("api.main.init_db"),
            patch("api.main.init_document_schema", return_value=True),
            patch(
                "api.main.vector_store.get_client",
                new=AsyncMock(side_effect=ConnectionError("offline")),
            ),
            patch("api.main.vector_store.close", new=AsyncMock()) as close,
            self.assertLogs("uvicorn.error", level="ERROR"),
        ):
            async with lifespan(None):
                reached_running_state = True
        self.assertTrue(reached_running_state)
        close.assert_awaited_once()
