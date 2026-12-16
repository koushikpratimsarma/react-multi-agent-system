"""Owned uploads, page-aware chunks and scoped PostgreSQL vector retrieval."""

import json
import logging
import math
from uuid import UUID, uuid4, uuid5

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from config import POSTGRES_URI
from documents import settings

ready = False
_vector_schema = "public"


def init_document_schema() -> bool:
    global ready, _vector_schema
    try:
        with psycopg.connect(POSTGRES_URI, connect_timeout=10) as conn:
            conn.execute("SET LOCAL lock_timeout = '10s'")
            conn.execute("SET LOCAL statement_timeout = '30s'")
            # Supabase may install vector in extensions rather than public.
            conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
            namespace = conn.execute(
                "SELECT n.nspname FROM pg_extension e "
                "JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'"
            ).fetchone()[0]
            vector_type = sql.Identifier(namespace, "vector")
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
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
            conn.execute(
                sql.SQL("""
                CREATE TABLE IF NOT EXISTS document_chunks (
                    id UUID PRIMARY KEY,
                    document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
                    page INTEGER NOT NULL,
                    ordinal INTEGER NOT NULL,
                    content TEXT NOT NULL,
                    embedding {}(384)
                )
            """).format(vector_type)
            )
            conn.execute(
                sql.SQL(
                    "ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS embedding {}(384)"
                ).format(vector_type)
            )
            column = conn.execute("""
                SELECT t.typname, a.atttypmod FROM pg_attribute a
                JOIN pg_type t ON t.oid = a.atttypid
                WHERE a.attrelid = 'document_chunks'::regclass
                AND a.attname = 'embedding' AND NOT a.attisdropped
            """).fetchone()
            if column != ("vector", settings.EMBEDDING_DIMENSIONS):
                raise ValueError("document_chunks.embedding must be vector(384).")
            # Preserve originals and text; only files without usable vectors need re-uploading.
            conn.execute(
                """
                UPDATE uploaded_documents d SET status = 'failed',
                    error = 'Please upload this file again to finish updating document search.'
                WHERE status = 'ready' AND (
                    embedding_model != %s
                    OR NOT EXISTS (SELECT 1 FROM document_chunks c WHERE c.document_id = d.id)
                    OR EXISTS (SELECT 1 FROM document_chunks c
                               WHERE c.document_id = d.id AND c.embedding IS NULL)
                )
            """,
                (settings.EMBEDDING_MODEL,),
            )
            # Obsolete external-vector metadata; source data stays in PostgreSQL.
            conn.execute(
                "ALTER TABLE uploaded_documents DROP COLUMN IF EXISTS vector_collection"
            )
            conn.execute("DROP TABLE IF EXISTS document_vector_deletions")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS conversation_documents (
                    thread_id TEXT NOT NULL REFERENCES conversations(thread_id) ON DELETE CASCADE,
                    document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
                    PRIMARY KEY (thread_id, document_id)
                )
            """)
            conn.execute("""
                UPDATE uploaded_documents SET status = 'failed',
                    error = 'Processing was interrupted. Please upload again.'
                WHERE status = 'processing' AND created_at < now() - interval '1 hour'
            """)
            conn.execute("""
                DELETE FROM uploaded_documents d
                WHERE created_at < now() - interval '1 day'
                AND NOT EXISTS (SELECT 1 FROM conversation_documents b WHERE b.document_id = d.id)
            """)
            # Custom JWT ownership is enforced by the backend's owning DB role.
            # Deny direct Supabase Data API access unless explicit policies are added.
            for table in (
                "uploaded_documents",
                "document_chunks",
                "conversation_documents",
            ):
                conn.execute(
                    sql.SQL("ALTER TABLE {} ENABLE ROW LEVEL SECURITY").format(
                        sql.Identifier(table)
                    )
                )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_documents_owner ON uploaded_documents(user_id)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_document_chunks_document ON document_chunks(document_id)"
            )
        _vector_schema = namespace
        ready = True
    except (psycopg.Error, ValueError):
        logging.getLogger("uvicorn.error").exception(
            "Document uploads unavailable. Enable the vector extension and check PostgreSQL schema permissions."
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


def _embedding(vector: list[float]) -> str:
    if (
        len(vector) != settings.EMBEDDING_DIMENSIONS
        or not all(math.isfinite(value) for value in vector)
        or not any(vector)
    ):
        raise ValueError("Embeddings must be finite, nonzero 384-dimensional vectors.")
    # A bound text parameter is cast to the extension's vector type in SQL.
    return json.dumps(vector, allow_nan=False, separators=(",", ":"))


async def finish_document(
    user_id: int,
    document_id: str,
    chunks: list[dict],
    vectors: list[list[float]],
    pages: int | None,
):
    require_store()
    if len(chunks) != len(vectors) or not chunks:
        raise ValueError("Document chunks and embeddings must be complete.")
    embeddings = [_embedding(vector) for vector in vectors]
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        # Serialize indexing and removal; text, vectors and Ready commit together.
        row = await (
            await conn.execute(
                "SELECT id FROM uploaded_documents WHERE id = %s AND user_id = %s FOR UPDATE",
                (document_id, user_id),
            )
        ).fetchone()
        if not row:
            return
        await conn.execute(
            "DELETE FROM document_chunks WHERE document_id = %s", (document_id,)
        )
        async with conn.cursor() as cur:
            await cur.executemany(
                sql.SQL("""
                INSERT INTO document_chunks (id, document_id, page, ordinal, content, embedding)
                VALUES (%s, %s, %s, %s, %s, %s::{})
            """).format(sql.Identifier(_vector_schema, "vector")),
                [
                    (
                        uuid5(UUID(document_id), str(index)),
                        document_id,
                        chunk["page"],
                        index,
                        chunk["content"],
                        embeddings[index],
                    )
                    for index, chunk in enumerate(chunks)
                ],
            )
        await conn.execute(
            "UPDATE uploaded_documents SET status = 'ready', error = NULL, pages = %s WHERE id = %s",
            (pages, document_id),
        )


async def fail_document(user_id: int, document_id: str, message: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        await conn.execute(
            "UPDATE uploaded_documents SET status = 'failed', error = %s WHERE id = %s AND user_id = %s",
            (message, document_id, user_id),
        )
        await conn.execute(
            """
            DELETE FROM document_chunks c USING uploaded_documents d
            WHERE c.document_id = d.id AND d.id = %s AND d.user_id = %s
        """,
            (document_id, user_id),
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
                "SELECT b.document_id::text FROM conversation_documents b "
                "JOIN uploaded_documents d ON d.id = b.document_id "
                "WHERE b.thread_id = %s AND d.status = 'ready' AND d.embedding_model = %s",
                (thread_id, settings.EMBEDDING_MODEL),
            )
        ).fetchall()
        if (
            len(set(document_ids) | {row[0] for row in existing})
            > settings.MAX_DOCUMENTS
        ):
            raise ValueError("A conversation can contain at most five attachments.")
        owned = await (
            await conn.execute(
                "SELECT id::text, status, embedding_model FROM uploaded_documents "
                "WHERE user_id = %s AND id = ANY(%s::uuid[]) FOR SHARE",
                (user_id, document_ids),
            )
        ).fetchall()
        if {row[0] for row in owned} != set(document_ids):
            raise PermissionError("Attachment not found.")
        if any(
            row[1] != "ready" or row[2] != settings.EMBEDDING_MODEL for row in owned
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
            DELETE FROM uploaded_documents d WHERE d.id = %s AND d.user_id = %s
            AND NOT EXISTS (SELECT 1 FROM conversation_documents b WHERE b.document_id = d.id)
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
                AND d.status = 'ready' AND d.embedding_model = %s
        """,
                (
                    user_id,
                    document_ids,
                    settings.EMBEDDING_MODEL,
                ),
            )
        ).fetchall()


async def search_chunks(
    user_id: int, document_ids: list[str], vector: list[float], limit: int = 8
) -> list[dict]:
    require_store()
    if not document_ids or limit <= 0:
        return []
    query = _embedding(vector)
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI, row_factory=dict_row
    ) as conn:
        # At most five files / 400 chunks each: exact cosine ranking after owner/file
        # filters avoids approximate-index filtering dropping relevant passages.
        return await (
            await conn.execute(
                sql.SQL("""
            SELECT d.id::text AS document_id, d.filename, c.page, c.ordinal, c.content
            FROM document_chunks c JOIN uploaded_documents d ON d.id = c.document_id
            WHERE d.user_id = %s AND d.id = ANY(%s::uuid[])
                AND d.status = 'ready' AND d.embedding_model = %s
                AND c.embedding IS NOT NULL
            ORDER BY c.embedding OPERATOR({}.<=>) %s::{}, c.id
            LIMIT %s
        """).format(
                    sql.Identifier(_vector_schema),
                    sql.Identifier(_vector_schema, "vector"),
                ),
                (user_id, document_ids, settings.EMBEDDING_MODEL, query, limit),
            )
        ).fetchall()
