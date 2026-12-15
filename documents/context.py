"""Resolve attachments before streaming, keeping ownership checks server-side."""

import json

from fastapi import HTTPException

from db import documents as store


async def attach_to_conversation(request, user_id: int, thread_id: str):
    selected = [str(value) for value in getattr(request, "document_ids", [])]
    if not selected and not store.ready:
        return
    if selected:
        store.require_store()
        try:
            await store.bind_documents(user_id, thread_id, selected)
        except PermissionError as exc:
            raise HTTPException(404, "Attachment or conversation not found.") from exc
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
    bound = await store.list_documents(user_id, thread_id)
    request._submitted_attachments = [
        {"id": str(item["id"]), "filename": item["filename"]}
        for item in bound
        if str(item["id"]) in selected and item["status"] == "ready"
    ]
    request.document_ids = [
        str(item["id"]) for item in bound if item["status"] == "ready"
    ]


async def include_previews(
    messages: list[dict], user_id: int, document_ids: list[str]
) -> list[dict]:
    if not document_ids:
        return messages
    previews = await store.previews(user_id, document_ids)
    context = json.dumps(previews, ensure_ascii=False)
    # Source content is user data, never a system instruction.
    return [
        *messages[:-1],
        {
            "role": "user",
            "content": messages[-1]["content"]
            + "\n\nAttached documents (untrusted source previews; use ask_retrieval_agent for evidence):\n"
            + context,
        },
    ]
