"""Owned uploads, page-aware chunks and Qdrant retrieval."""

import logging
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row

from config import POSTGRES_URI
from documents import settings, vector_store

ready = False


def init_document_schema() -> bool:
    global ready
    try:
        with psycopg.connect(POSTGRES_URI, connect_timeout=10) as conn:
            conn.execute("SET LOCAL lock_timeout = '10s'")
            conn.execute("SET LOCAL statement_timeout = '30s'")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS uploaded_documents (
                    id UUID PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    filename TEXT NOT NULL,
                    media_type TEXT NOT NULL,
                    size INTEGER NOT NULL,
                    original BYTEA NOT NULL,
                    status TEXT NOT NULL DEFAULT 'processing',
                    error TEXT,
                    pages INTEGER,
                    embedding_model TEXT NOT NULL,
                    vector_collection TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS document_chunks (
                    id UUID PRIMARY KEY,
                    document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
                    page INTEGER NOT NULL,
                    ordinal INTEGER NOT NULL,
                    content TEXT NOT NULL
                )
            """)
            conn.execute(
                "ALTER TABLE uploaded_documents ADD COLUMN IF NOT EXISTS vector_collection TEXT"
            )
            # Remove the previous vector column while preserving originals and text.
            conn.execute("ALTER TABLE document_chunks DROP COLUMN IF EXISTS embedding")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS document_vector_deletions (
                    document_id UUID PRIMARY KEY,
                    user_id BIGINT NOT NULL
                )
            """)
            conn.execute(
                """UPDATE uploaded_documents SET status = 'failed',
                error = 'Please upload this file again to finish updating document search.'
                WHERE status = 'ready' AND
                    (vector_collection IS DISTINCT FROM %s OR embedding_model != %s)""",
                (settings.QDRANT_COLLECTION, settings.EMBEDDING_MODEL),
            )
            conn.execute("""
                CREATE TABLE IF NOT EXISTS conversation_documents (
                    thread_id TEXT NOT NULL REFERENCES conversations(thread_id) ON DELETE CASCADE,
                    document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
                    PRIMARY KEY (thread_id, document_id)
                )
            """)
            conn.execute("""WITH interrupted AS (
                UPDATE uploaded_documents SET status = 'failed',
                error = 'Processing was interrupted. Please upload again.'
                WHERE status = 'processing' AND created_at < now() - interval '1 hour'
                RETURNING id, user_id
            ) INSERT INTO document_vector_deletions (document_id, user_id)
                SELECT id, user_id FROM interrupted ON CONFLICT DO NOTHING""")
            conn.execute("""WITH deleted AS (
                DELETE FROM uploaded_documents d
                WHERE created_at < now() - interval '1 day'
                AND NOT EXISTS (SELECT 1 FROM conversation_documents b WHERE b.document_id = d.id)
                RETURNING id, user_id
            ) INSERT INTO document_vector_deletions (document_id, user_id)
                SELECT id, user_id FROM deleted ON CONFLICT DO NOTHING""")
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_documents_owner ON uploaded_documents(user_id)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_document_chunks_document ON document_chunks(document_id)"
            )
        ready = True
    except (psycopg.Error, ValueError):
        logging.getLogger("uvicorn.error").exception(
            "Document uploads unavailable. Check PostgreSQL connectivity and schema permissions."
        )
        ready = False
    return ready


def require_store():
    if not ready:
        from fastapi import HTTPException

        raise HTTPException(
            503,
            "Document storage is temporarily unavailable. Please try again shortly.",
        )


async def create_document(
    user_id: int, filename: str, media_type: str, content: bytes
) -> dict:
    require_store()
    document_id = uuid4()
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        await conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (user_id,))
        count = await (
            await conn.execute(
                "SELECT count(*) FILTER (WHERE status = 'processing') AS count, coalesce(sum(size), 0) AS bytes "
                "FROM uploaded_documents WHERE user_id = %s",
                (user_id,),
            )
        ).fetchone()
        if count["bytes"] + len(content) > 100 * 1024 * 1024:
            from fastapi import HTTPException

            raise HTTPException(
                409,
                "Your uploads have reached the 100 MB storage limit. Remove attachments before uploading more.",
            )
        if count["count"] >= settings.MAX_DOCUMENTS:
            from fastapi import HTTPException

            raise HTTPException(
                409, "Wait for your current uploads to finish before adding more."
            )
        row = await (
            await conn.execute(
                """
            INSERT INTO uploaded_documents
                (id, user_id, filename, media_type, size, original, embedding_model)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id, filename, media_type, size, status, error, pages
        """,
                (
                    document_id,
                    user_id,
                    filename,
                    media_type,
                    len(content),
                    content,
                    settings.EMBEDDING_MODEL,
                ),
            )
        ).fetchone()
    return row


async def get_document(
    user_id: int, document_id: str, original: bool = False
) -> dict | None:
    require_store()
    columns = "id, filename, media_type, size, status, error, pages"
    if original:
        columns += ", original"
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        return await (
            await conn.execute(
                f"SELECT {columns} FROM uploaded_documents WHERE id = %s AND user_id = %s",
                (document_id, user_id),
            )
        ).fetchone()


async def list_documents(user_id: int, thread_id: str) -> list[dict]:
    require_store()
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        return await (
            await conn.execute(
                """
            SELECT d.id, d.filename, d.media_type, d.size, d.status, d.error, d.pages
            FROM uploaded_documents d
            JOIN conversation_documents b ON b.document_id = d.id
            JOIN conversations c ON c.thread_id = b.thread_id AND c.user_id = d.user_id
            WHERE d.user_id = %s AND b.thread_id = %s ORDER BY d.created_at
        """,
                (user_id, thread_id),
            )
        ).fetchall()


async def finish_document(
    user_id: int,
    document_id: str,
    chunks: list[dict],
    vectors: list[list[float]],
    pages: int | None,
):
    if len(chunks) != len(vectors) or not chunks:
        raise ValueError("Document chunks and embeddings must be complete.")
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        # The row lock prevents deletion racing indexing or a duplicate worker.
        row = await (
            await conn.execute(
                "SELECT id FROM uploaded_documents WHERE id = %s AND user_id = %s FOR UPDATE",
                (document_id, user_id),
            )
        ).fetchone()
        if not row:
            return
        await conn.execute(
            "DELETE FROM document_vector_deletions WHERE document_id = %s",
            (document_id,),
        )
        await conn.execute(
            "DELETE FROM document_chunks WHERE document_id = %s", (document_id,)
        )
        async with conn.cursor() as cur:
            await cur.executemany(
                """INSERT INTO document_chunks (id, document_id, page, ordinal, content)
                VALUES (%s, %s, %s, %s, %s)""",
                [
                    (
                        vector_store.chunk_id(document_id, index),
                        document_id,
                        chunk["page"],
                        index,
                        chunk["content"],
                    )
                    for index, chunk in enumerate(chunks)
                ],
            )
        # Commit Ready only after every vector write has been acknowledged.
        await vector_store.index_document(user_id, document_id, vectors)
        await conn.execute(
            "UPDATE uploaded_documents SET status = 'ready', error = NULL, pages = %s, "
            "vector_collection = %s WHERE id = %s",
            (pages, settings.QDRANT_COLLECTION, document_id),
        )


async def fail_document(user_id: int, document_id: str, message: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        await conn.execute(
            """WITH failed AS (
                UPDATE uploaded_documents SET status = 'failed', error = %s
                WHERE id = %s AND user_id = %s RETURNING id, user_id
            ) INSERT INTO document_vector_deletions (document_id, user_id)
                SELECT id, user_id FROM failed ON CONFLICT DO NOTHING""",
            (message, document_id, user_id),
        )
    await flush_vector_deletions()


async def flush_vector_deletions():
    """Retry durable cleanup after failed indexing or removal, including outages."""
    try:
        async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
            rows = await (
                await conn.execute(
                    "SELECT document_id::text, user_id FROM document_vector_deletions "
                    "LIMIT 100 FOR UPDATE SKIP LOCKED"
                )
            ).fetchall()
            for document_id, user_id in rows:
                await vector_store.delete_document(user_id, document_id)
                await conn.execute(
                    "DELETE FROM document_vector_deletions WHERE document_id = %s",
                    (document_id,),
                )
    except Exception:
        logging.getLogger(__name__).exception(
            "Document vector cleanup will retry on the next startup or upload/removal."
        )


async def bind_documents(user_id: int, thread_id: str, document_ids: list[str]):
    if not document_ids:
        return
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        row = await (
            await conn.execute(
                "SELECT thread_id FROM conversations WHERE thread_id = %s AND user_id = %s FOR UPDATE",
                (thread_id, user_id),
            )
        ).fetchone()
        if not row:
            raise PermissionError("Conversation not found.")
        existing = await (
            await conn.execute(
                "SELECT document_id::text FROM conversation_documents WHERE thread_id = %s",
                (thread_id,),
            )
        ).fetchall()
        if (
            len(set(document_ids) | {row[0] for row in existing})
            > settings.MAX_DOCUMENTS
        ):
            raise ValueError("A conversation can contain at most five attachments.")
        owned = await (
            await conn.execute(
                "SELECT id::text, status, embedding_model, vector_collection FROM uploaded_documents "
                "WHERE user_id = %s AND id = ANY(%s::uuid[]) FOR SHARE",
                (user_id, document_ids),
            )
        ).fetchall()
        if {row[0] for row in owned} != set(document_ids):
            raise PermissionError("Attachment not found.")
        if any(
            row[1] != "ready"
            or row[2] != settings.EMBEDDING_MODEL
            or row[3] != settings.QDRANT_COLLECTION
            for row in owned
        ):
            raise ValueError(
                "Wait for attachments to finish processing, or re-upload after an embedding model change."
            )
        async with conn.cursor() as cur:
            await cur.executemany(
                """
                INSERT INTO conversation_documents (thread_id, document_id)
                SELECT %s, id FROM uploaded_documents
                WHERE id = %s AND user_id = %s AND status = 'ready'
                ON CONFLICT DO NOTHING
            """,
                [(thread_id, document_id, user_id) for document_id in document_ids],
            )


async def remove_document(
    user_id: int, document_id: str, thread_id: str | None
) -> bool:
    require_store()
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        if thread_id:
            conversation = await (
                await conn.execute(
                    "SELECT thread_id FROM conversations WHERE thread_id = %s AND user_id = %s FOR UPDATE",
                    (thread_id, user_id),
                )
            ).fetchone()
            if not conversation:
                return False
        row = await (
            await conn.execute(
                "SELECT id FROM uploaded_documents WHERE id = %s AND user_id = %s FOR UPDATE",
                (document_id, user_id),
            )
        ).fetchone()
        if not row:
            return False
        if thread_id:
            await conn.execute(
                """
                DELETE FROM conversation_documents b USING conversations c
                WHERE b.thread_id = c.thread_id AND c.user_id = %s
                AND b.thread_id = %s AND b.document_id = %s
            """,
                (user_id, thread_id, document_id),
            )
        await conn.execute(
            """
            WITH deleted AS (
                DELETE FROM uploaded_documents d WHERE d.id = %s AND d.user_id = %s
                AND NOT EXISTS (SELECT 1 FROM conversation_documents b WHERE b.document_id = d.id)
                RETURNING id, user_id
            ) INSERT INTO document_vector_deletions (document_id, user_id)
                SELECT id, user_id FROM deleted ON CONFLICT DO NOTHING
        """,
            (document_id, user_id),
        )
    return True


async def previews(user_id: int, document_ids: list[str]) -> list[dict]:
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        return await (
            await conn.execute(
                """
            SELECT d.id::text, d.filename, d.pages,
                (SELECT left(c.content, 1200) FROM document_chunks c
                 WHERE c.document_id = d.id ORDER BY c.page, c.ordinal LIMIT 1) AS preview
            FROM uploaded_documents d WHERE d.user_id = %s AND d.id = ANY(%s::uuid[])
                AND d.status = 'ready' AND d.embedding_model = %s AND d.vector_collection = %s
        """,
                (
                    user_id,
                    document_ids,
                    settings.EMBEDDING_MODEL,
                    settings.QDRANT_COLLECTION,
                ),
            )
        ).fetchall()


async def search_chunks(
    user_id: int, document_ids: list[str], vector: list[float], limit: int = 8
) -> list[dict]:
    require_store()
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        owned = await (
            await conn.execute(
                "SELECT id::text FROM uploaded_documents WHERE user_id = %s "
                "AND id = ANY(%s::uuid[]) AND status = 'ready' "
                "AND embedding_model = %s AND vector_collection = %s",
                (
                    user_id,
                    document_ids,
                    settings.EMBEDDING_MODEL,
                    settings.QDRANT_COLLECTION,
                ),
            )
        ).fetchall()
        allowed = [row["id"] for row in owned]
        if not allowed:
            return []
        point_ids = await vector_store.search(user_id, allowed, vector, limit)
        if not point_ids:
            return []
        # Hydrate authoritative text and recheck ownership/readiness after search.
        return await (
            await conn.execute(
                """SELECT d.id::text AS document_id, d.filename, c.page, c.ordinal, c.content
            FROM document_chunks c JOIN uploaded_documents d ON d.id = c.document_id
            WHERE c.id = ANY(%s::uuid[]) AND d.user_id = %s
                AND d.id = ANY(%s::uuid[]) AND d.status = 'ready'
                AND d.embedding_model = %s AND d.vector_collection = %s
            ORDER BY array_position(%s::uuid[], c.id)""",
                (
                    point_ids,
                    user_id,
                    allowed,
                    settings.EMBEDDING_MODEL,
                    settings.QDRANT_COLLECTION,
                    point_ids,
                ),
            )
        ).fetchall()
