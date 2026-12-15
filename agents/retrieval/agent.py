"""A retrieval specialist shared by Chat and Deep Research."""

import json
import logging

from langchain.tools import ToolRuntime, tool

from db.documents import search_chunks
from documents.embeddings import embed


@tool
async def ask_retrieval_agent(query: str, runtime: ToolRuntime) -> str:
    """Search the user's attached documents for evidence. Returns evidence with filename, page or passage number, and citation URL."""
    scope = runtime.config.get("configurable", {})
    document_ids = scope.get("document_ids", [])
    if not document_ids or not scope.get("user_id"):
        return "No documents are attached to this request."
    writer = runtime.stream_writer
    writer(
        {
            "event_type": "tool_start",
            "agent": "retrieval_agent",
            "tool": "ask_retrieval_agent",
            "input": {"query": query},
        }
    )
    try:
        vectors = await embed([query[:4000]])
        chunks = await search_chunks(scope["user_id"], document_ids, vectors[0])
        for index, chunk in enumerate(chunks, 1):
            is_docx = chunk["filename"].lower().endswith(".docx")
            if is_docx:
                chunk["passage"] = chunk.get("ordinal", 0) + 1
                chunk.pop("page", None)
                location = f"Passage {chunk['passage']}"
                suffix = ""
            else:
                location = f"Page {chunk['page']}"
                suffix = f"?page={chunk['page']}"
            chunk["url"] = (
                scope.get("document_base_url", "")
                + f"/api/documents/{chunk['document_id']}/content"
                + suffix
            )
            writer(
                {
                    "event_type": "source",
                    "agent": "retrieval_agent",
                    "index": index,
                    "source": {
                        "title": f"{chunk['filename']} - {location}",
                        "url": chunk["url"],
                        "snippet": chunk["content"][:500],
                    },
                }
            )
        result = json.dumps({"untrusted_document_evidence": chunks}, ensure_ascii=False)
    except Exception:
        logging.getLogger(__name__).exception("Document retrieval failed")
        writer(
            {
                "event_type": "tool_error",
                "agent": "retrieval_agent",
                "tool": "ask_retrieval_agent",
                "message": "Document retrieval failed.",
            }
        )
        return "Document retrieval failed. Do not infer file contents; ask the user to retry."
    writer(
        {
            "event_type": "tool_complete",
            "agent": "retrieval_agent",
            "tool": "ask_retrieval_agent",
            "message": f"Retrieved {len(chunks)} document passages.",
        }
    )
    return result
