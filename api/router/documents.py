"""Authenticated upload, processing status and original-file access."""

from typing import Annotated
from urllib.parse import quote
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Response,
    UploadFile,
)

from api.schemas.documents import DocumentOut
from auth.dependencies import get_current_user
from auth.schemas import UserOut
from db import documents as store
from documents import settings, vector_store
from documents.processing import process_document, validate_upload

CurrentUser = Annotated[UserOut, Depends(get_current_user)]
router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.post("", response_model=DocumentOut, status_code=202)
async def upload_document(
    background: BackgroundTasks,
    file: UploadFile,
    user: CurrentUser,
):
    store.require_store()
    try:
        try:
            await vector_store.get_client()
        except Exception as exc:
            raise HTTPException(
                503,
                "Document search is temporarily unavailable. Please try again shortly.",
            ) from exc
        content = await file.read(settings.MAX_FILE_BYTES + 1)
        filename, suffix, media_type = validate_upload(file.filename or "", content)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        await file.close()
    document = await store.create_document(user.id, filename, media_type, content)
    background.add_task(store.flush_vector_deletions)
    background.add_task(process_document, user.id, str(document["id"]), content, suffix)
    return document


@router.get("", response_model=list[DocumentOut])
async def list_documents(thread_id: str, user: CurrentUser):
    return await store.list_documents(user.id, thread_id)


@router.get("/{document_id}", response_model=DocumentOut)
async def document_status(document_id: UUID, user: CurrentUser):
    document = await store.get_document(user.id, str(document_id))
    if not document:
        raise HTTPException(404, "Document not found.")
    return document


@router.get("/{document_id}/content")
async def document_content(document_id: UUID, user: CurrentUser):
    document = await store.get_document(user.id, str(document_id), original=True)
    if not document:
        raise HTTPException(404, "Document not found.")
    return Response(
        bytes(document["original"]),
        media_type=document["media_type"],
        headers={
            "Content-Disposition": "inline; filename*=UTF-8''"
            + quote(document["filename"], safe=""),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/{document_id}", status_code=204)
async def remove_document(
    document_id: UUID,
    user: CurrentUser,
    background: BackgroundTasks,
    thread_id: str | None = None,
):
    if not await store.remove_document(user.id, str(document_id), thread_id):
        raise HTTPException(404, "Document not found.")
    background.add_task(store.flush_vector_deletions)
    return Response(status_code=204)
