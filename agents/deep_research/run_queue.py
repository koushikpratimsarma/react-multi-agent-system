"""Persistent coordination for research questions added while a run is active."""
import uuid
import psycopg
from config import POSTGRES_URI

MAX_QUESTIONS = 20

async def start_run(thread_id: str, question_count: int, phase: str = "researching", require_approval: bool = False) -> str:
    run_id = uuid.uuid4().hex
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        await conn.execute("SELECT thread_id FROM conversations WHERE thread_id = %s FOR UPDATE", (thread_id,))
        if require_approval:
            cursor = await conn.execute("SELECT phase FROM research_runs WHERE thread_id = %s ORDER BY created_at DESC LIMIT 1", (thread_id,))
            previous = await cursor.fetchone()
            if previous and previous[0] != "awaiting_approval":
                raise ValueError("This plan is no longer awaiting approval. Start a new request.")
        await conn.execute(
            "INSERT INTO research_runs (run_id, thread_id, phase, question_count) VALUES (%s, %s, %s, %s)",
            (run_id, thread_id, phase, question_count),
        )
    return run_id

async def add_question(thread_id: str, run_id: str, question: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT run_id, question_count FROM research_runs WHERE thread_id = %s AND run_id = %s AND phase = 'researching' FOR UPDATE",
                (thread_id, run_id),
            )
            row = await cur.fetchone()
            if not row:
                raise ValueError("Research is no longer accepting questions.")
            run_id, count = row
            if count >= MAX_QUESTIONS:
                raise ValueError(f"A research run can include up to {MAX_QUESTIONS} questions.")
            number = count + 1
            question_id = uuid.uuid4().hex
            await cur.execute("UPDATE research_runs SET question_count = %s WHERE run_id = %s", (number, run_id))
            await cur.execute(
                "INSERT INTO research_run_questions (question_id, run_id, question_number, question) VALUES (%s, %s, %s, %s)",
                (question_id, run_id, number, question),
            )
    return {"question_id": question_id, "current_question": number, "question": question}

async def take_questions(run_id: str, close_if_empty: bool = False):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        async with conn.cursor() as cur:
            await cur.execute("SELECT phase FROM research_runs WHERE run_id = %s FOR UPDATE", (run_id,))
            row = await cur.fetchone()
            if not row or row[0] != "researching":
                return []
            await cur.execute(
                "UPDATE research_run_questions SET claimed = TRUE WHERE run_id = %s AND NOT claimed RETURNING question_id, question_number, question",
                (run_id,),
            )
            questions = await cur.fetchall()
            if not questions and close_if_empty:
                await cur.execute("UPDATE research_runs SET phase = 'synthesizing' WHERE run_id = %s", (run_id,))
    return sorted(
        ({"question_id": row[0], "current_question": row[1], "question": row[2]} for row in questions),
        key=lambda item: item["current_question"],
    )

async def finish_run(run_id: str, phase: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        cursor = await conn.execute(
            """UPDATE research_runs SET phase = CASE
               WHEN phase IN ('cancel_requested', 'cancelled') THEN 'cancelled'
               ELSE %s END WHERE run_id = %s RETURNING phase""", (phase, run_id))
        row = await cursor.fetchone()
        return row[0] if row else "cancelled"


async def run_phase(run_id: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        cursor = await conn.execute("SELECT phase FROM research_runs WHERE run_id = %s", (run_id,))
        row = await cursor.fetchone()
        return row[0] if row else "cancelled"


async def request_cancellation(thread_id: str):
    async with await psycopg.AsyncConnection.connect(POSTGRES_URI) as conn:
        await conn.execute("SELECT thread_id FROM conversations WHERE thread_id = %s FOR UPDATE", (thread_id,))
        cursor = await conn.execute(
            """UPDATE research_runs SET phase = CASE
               WHEN phase = 'awaiting_approval' THEN 'cancelled' ELSE 'cancel_requested' END
               WHERE thread_id = %s AND phase IN ('planning', 'awaiting_approval', 'researching', 'synthesizing', 'cancel_requested')
               RETURNING run_id""", (thread_id,))
        return [row[0] for row in await cursor.fetchall()]
