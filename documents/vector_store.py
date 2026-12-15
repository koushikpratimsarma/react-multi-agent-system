"""Async Qdrant adapter; PostgreSQL remains authoritative for source content."""

import asyncio
from uuid import UUID, uuid5

from qdrant_client import AsyncQdrantClient, models
from qdrant_client.http.exceptions import UnexpectedResponse

from documents import settings

_client = None
_init_lock = asyncio.Lock()


def chunk_id(document_id: str, ordinal: int) -> str:
    return str(uuid5(UUID(document_id), str(ordinal)))


async def get_client() -> AsyncQdrantClient:
    global _client
    async with _init_lock:
        if _client is not None:
            return _client
        client = AsyncQdrantClient(
            url=settings.QDRANT_URL,
            api_key=settings.QDRANT_API_KEY or None,
            timeout=15,
        )
        try:
            if not await client.collection_exists(settings.QDRANT_COLLECTION):
                try:
                    await client.create_collection(
                        settings.QDRANT_COLLECTION,
                        vectors_config=models.VectorParams(
                            size=settings.EMBEDDING_DIMENSIONS,
                            distance=models.Distance.COSINE,
                        ),
                    )
                except UnexpectedResponse as exc:
                    # Another API worker may have created the collection first.
                    if exc.status_code != 409:
                        raise
            info = await client.get_collection(settings.QDRANT_COLLECTION)
            vectors = info.config.params.vectors
            if not isinstance(vectors, models.VectorParams) or (
                vectors.size != settings.EMBEDDING_DIMENSIONS
                or vectors.distance != models.Distance.COSINE
            ):
                raise ValueError(
                    "Qdrant collection must use 384-dimensional cosine vectors."
                )
            for field, schema in (
                ("user_id", models.PayloadSchemaType.INTEGER),
                ("document_id", models.PayloadSchemaType.KEYWORD),
                ("embedding_model", models.PayloadSchemaType.KEYWORD),
            ):
                if field not in info.payload_schema:
                    await client.create_payload_index(
                        settings.QDRANT_COLLECTION,
                        field,
                        field_schema=schema,
                        wait=True,
                    )
        except BaseException:
            await client.close()
            raise
        _client = client
        return client


async def close():
    global _client
    client, _client = _client, None
    if client is not None:
        await client.close()


def _scope(user_id: int, document_ids: list[str]) -> list[models.FieldCondition]:
    return [
        models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id)),
        models.FieldCondition(
            key="document_id", match=models.MatchAny(any=document_ids)
        ),
    ]


async def delete_document(user_id: int, document_id: str):
    client = await get_client()
    await client.delete(
        settings.QDRANT_COLLECTION,
        points_selector=models.Filter(must=_scope(user_id, [document_id])),
        wait=True,
    )


async def index_document(user_id: int, document_id: str, vectors: list[list[float]]):
    client = await get_client()
    # Retrying a document replaces its points without accumulating duplicates.
    await delete_document(user_id, document_id)
    for start in range(0, len(vectors), 64):
        await client.upsert(
            settings.QDRANT_COLLECTION,
            points=[
                models.PointStruct(
                    id=chunk_id(document_id, index),
                    vector=vector,
                    payload={
                        "user_id": user_id,
                        "document_id": document_id,
                        "embedding_model": settings.EMBEDDING_MODEL,
                    },
                )
                for index, vector in enumerate(vectors[start : start + 64], start)
            ],
            wait=True,
        )


async def search(
    user_id: int, document_ids: list[str], vector: list[float], limit: int
) -> list[str]:
    if not document_ids:
        return []
    client = await get_client()
    result = await client.query_points(
        settings.QDRANT_COLLECTION,
        query=vector,
        query_filter=models.Filter(
            must=[
                *_scope(user_id, document_ids),
                models.FieldCondition(
                    key="embedding_model",
                    match=models.MatchValue(value=settings.EMBEDDING_MODEL),
                ),
            ]
        ),
        limit=limit,
        with_payload=False,
        with_vectors=False,
    )
    return [str(point.id) for point in result.points]
