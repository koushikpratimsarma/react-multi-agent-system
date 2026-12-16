import psycopg
from psycopg.rows import dict_row

from config import POSTGRES_URI
from psycopg.types.json import Jsonb

def init_db():
    """Create application tables and apply additive compatibility migrations.

    This is called automatically at app startup so the application can be
    deployed against a fresh PostgreSQL database (e.g. the database created
    on Render) without having to create the tables manually first. Existing
    message tables are upgraded without deleting messages or their metadata.
    """
    # Fail startup with a useful error if the database is unreachable or a
    # migration is blocked by another transaction, rather than waiting forever.
    with psycopg.connect(
        POSTGRES_URI,
        connect_timeout=10,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute("SET LOCAL lock_timeout = '10s'")
            cur.execute("SET LOCAL statement_timeout = '30s'")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id BIGSERIAL PRIMARY KEY,
                    thread_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    agent_name TEXT,
                    content TEXT NOT NULL,
                    activity JSONB NOT NULL DEFAULT '[]'::jsonb,
                    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
                    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )
            # CREATE TABLE IF NOT EXISTS does not upgrade an existing table.
            # Keep this migration idempotent for databases created by older releases.
            cur.execute(
                """
                ALTER TABLE chat_messages
                    ADD COLUMN IF NOT EXISTS activity JSONB NOT NULL DEFAULT '[]'::jsonb,
                    ADD COLUMN IF NOT EXISTS sources JSONB NOT NULL DEFAULT '[]'::jsonb,
                    ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS tool_calls (
                    id BIGSERIAL PRIMARY KEY,
                    thread_id TEXT NOT NULL,
                    agent_name TEXT,
                    tool_name TEXT NOT NULL,
                    tool_input TEXT,
                    tool_output TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id BIGSERIAL PRIMARY KEY,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    thread_id TEXT PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    title TEXT NOT NULL DEFAULT 'New Chat',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )

            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_conversations_user_id
                ON conversations(user_id)
                """
            )

            cur.execute("""
                CREATE TABLE IF NOT EXISTS research_runs (
                    run_id TEXT PRIMARY KEY,
                    thread_id TEXT NOT NULL REFERENCES conversations(thread_id) ON DELETE CASCADE,
                    phase TEXT NOT NULL,
                    question_count INTEGER NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
            cur.execute("""
                CREATE TABLE IF NOT EXISTS research_run_questions (
                    question_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL REFERENCES research_runs(run_id) ON DELETE CASCADE,
                    question_number INTEGER NOT NULL,
                    question TEXT NOT NULL,
                    claimed BOOLEAN NOT NULL DEFAULT FALSE
                )
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_research_runs_thread ON research_runs(thread_id, created_at DESC)")

        conn.commit()

async def create_conversation(
    thread_id: str,
    user_id: int,
    title: str = "New Chat",
):
    """Create a conversation owned by a specific user."""

    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO conversations (thread_id, user_id, title)
                VALUES (%s, %s, %s)
                """,
                (thread_id, user_id, title),
            )

        await conn.commit()


async def verify_conversation_owner(
    thread_id: str,
    user_id: int,
) -> bool:
    """Check whether a conversation belongs to the given user."""

    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM conversations
                    WHERE thread_id = %s
                    AND user_id = %s
                )
                """,
                (thread_id, user_id),
            )

            result = await cur.fetchone()
            return result[0]


async def delete_conversation(thread_id: str, user_id: int) -> bool:
    """Delete a conversation belonging to the specified user."""

    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        async with conn.cursor() as cur:
            # Confirm ownership
            await cur.execute(
                """
                SELECT 1 FROM conversations
                WHERE thread_id = %s AND user_id = %s
                """,
                (thread_id, user_id),
            )

            if not await cur.fetchone():
                return False

            # Delete associated messages
            await cur.execute(
                "DELETE FROM chat_messages WHERE thread_id = %s",
                (thread_id,),
            )

            # Delete associated tool calls
            await cur.execute(
                "DELETE FROM tool_calls WHERE thread_id = %s",
                (thread_id,),
            )

            # Delete the conversation
            await cur.execute(
                """
                DELETE FROM conversations
                WHERE thread_id = %s AND user_id = %s
                """,
                (thread_id, user_id),
            )

            return cur.rowcount > 0


def save_message(
    thread_id: str,
    role: str,
    content: str,
    agent_name: str = None,
):
    with psycopg.connect(POSTGRES_URI) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO chat_messages
                (thread_id, role, agent_name, content)
                VALUES (%s, %s, %s, %s)
                """,
                (
                    thread_id,
                    role,
                    agent_name,
                    content,
                ),
            )

        conn.commit()


async def async_save_message(
    thread_id: str,
    user_id: int,
    role: str,
    content: str,
    agent_name: str = None,
    activity: list = None,
    sources: list = None,
    attachments: list = None,
):
    """Save a message only if the conversation belongs to the user."""

    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO chat_messages
                    (
                        thread_id,
                        role,
                        agent_name,
                        content,
                        activity,
                        sources,
                        attachments
                    )
                SELECT %s, %s, %s, %s, %s, %s, %s
                WHERE EXISTS (
                    SELECT 1
                    FROM conversations
                    WHERE thread_id = %s
                    AND user_id = %s
                )
                """,
                (
                    thread_id,
                    role,
                    agent_name,
                    content,
                    Jsonb(activity or []),
                    Jsonb(sources or []),
                    Jsonb(attachments or []),
                    thread_id,
                    user_id,
                ),
            )

            if cur.rowcount == 0:
                raise PermissionError(
                    "Conversation not found or access denied."
                )

        await conn.commit()


async def get_messages(
    thread_id: str,
    user_id: int,
) -> list[dict]:
    """Load messages only if the conversation belongs to the user."""

    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:
        async with conn.cursor(row_factory=dict_row) as cur:
            await cur.execute(
                """
                SELECT
                    cm.role,
                    cm.agent_name,
                    cm.content,
                    cm.activity,
                    cm.sources,
                    cm.attachments
                FROM chat_messages AS cm
                INNER JOIN conversations AS c
                    ON cm.thread_id = c.thread_id
                WHERE c.thread_id = %s
                AND c.user_id = %s
                ORDER BY cm.created_at ASC
                """,
                (thread_id, user_id),
            )

            rows = await cur.fetchall()

            return [
                {
                    "role": row["role"],
                    "content": row["content"],
                    "agent_name": row["agent_name"],
                    "activity": row["activity"] or [],
                    "sources": row["sources"] or [],
                    "attachments": row["attachments"] or [],
                }
                for row in rows
            ]


async def list_conversations(user_id: int) -> list[dict]:
    """Return all conversations belonging to a specific user."""

    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:
        async with conn.cursor(row_factory=dict_row) as cur:
            await cur.execute(
                """
                SELECT
                    thread_id,
                    title,
                    created_at,
                    updated_at
                FROM conversations
                WHERE user_id = %s
                ORDER BY updated_at DESC
                """,
                (user_id,),
            )

            rows = await cur.fetchall()

            return [
                {
                    "thread_id": row["thread_id"],
                    "title": row["title"],
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                }
                for row in rows
            ]


async def async_save_tool_call(
    thread_id: str,
    agent_name: str,
    tool_name: str,
    tool_input: str,
    tool_output: str,
):
    async with await psycopg.AsyncConnection.connect(
        POSTGRES_URI
    ) as conn:

        async with conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO tool_calls
                (thread_id, agent_name, tool_name, tool_input, tool_output)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    thread_id,
                    agent_name,
                    tool_name,
                    tool_input,
                    tool_output,
                ),
            )

        await conn.commit()


# ---------------------------------------------------------
# Users
# ---------------------------------------------------------

def get_user(username: str):
    """Prefer an exact username; allow case folding only for a unique match.

    Legacy databases can contain accounts differing only in capitalization.
    Never choose arbitrarily between those identities.
    """
    with psycopg.connect(POSTGRES_URI, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, username, password_hash, is_admin
                FROM users
                WHERE lower(username) = lower(%s)
                """,
                (username,),
            )
            matches = cur.fetchall()
            for user in matches:
                if user["username"] == username:
                    return user
            return matches[0] if len(matches) == 1 else None


def create_user(
    username: str,
    password_hash: str,
    is_admin: bool = False,
) -> bool:
    """Insert a new user.

    Returns ``True`` when the account was created and ``False`` when the
    username already exists (existing rows are never overwritten).
    """
    with psycopg.connect(POSTGRES_URI) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO users (username, password_hash, is_admin)
                VALUES (%s, %s, %s)
                ON CONFLICT (username) DO NOTHING
                """,
                (username, password_hash, is_admin),
            )
            created = cur.rowcount == 1
        conn.commit()
        return created