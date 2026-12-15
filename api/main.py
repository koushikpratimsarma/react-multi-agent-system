"""FastAPI application assembly."""

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.router.chat import router as chat_router
from api.router.conversations import router as conversations_router
from api.router.documents import router as documents_router
from auth.router import api_router as auth_api_router
from db.database import init_db
from db.documents import flush_vector_deletions, init_document_schema
from documents import vector_store

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create the chat_messages / tool_calls / users tables if they do not
    # exist yet. This makes the app work against a fresh PostgreSQL database
    # (e.g. on Render) without manual schema setup.
    #
    # init_db() is intentionally synchronous because the CLI entry point
    # (main.py) also uses it. Running it in a worker thread here keeps the
    # event loop free during startup.
    logger.info("Initializing database schema.")
    try:
        await asyncio.to_thread(init_db)
    except Exception:
        logger.exception("Database initialization failed; application startup aborted.")
        raise
    logger.info("Database schema ready.")
    documents_ready = await asyncio.to_thread(init_document_schema)
    try:
        if documents_ready:
            try:
                await vector_store.get_client()
                await flush_vector_deletions()
            except Exception:
                logger.exception(
                    "Document search unavailable; check Qdrant connection settings."
                )
        yield
    finally:
        await vector_store.close()


app = FastAPI(
    title="Multi-Agent System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_api_router)
app.include_router(chat_router)
app.include_router(documents_router)
app.include_router(conversations_router)


@app.get("/health")
def health_check():
    return {"status": "ok"}
