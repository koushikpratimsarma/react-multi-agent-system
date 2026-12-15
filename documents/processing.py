"""Validate and process bounded uploads without blocking the API event loop."""

import asyncio
import io
import logging
import zipfile
from pathlib import PurePosixPath

from db import documents as store
from documents import settings
from documents.chunking import chunk_pages
from documents.embeddings import embed
from documents.parsers import parse_document

_processing = asyncio.Semaphore(1)


def validate_upload(filename: str, content: bytes) -> tuple[str, str, str]:
    filename = PurePosixPath(filename.replace("\\", "/")).name[:180]
    suffix = PurePosixPath(filename).suffix.lower()
    if suffix not in settings.ALLOWED_FILES:
        raise ValueError("Use a PDF, DOCX, PNG or JPEG file.")
    if not content or len(content) > settings.MAX_FILE_BYTES:
        raise ValueError("Files must be nonempty and no larger than 5 MB.")
    valid = False
    if suffix == ".pdf":
        valid = b"%PDF-" in content[:1024]
    elif suffix in (".png", ".jpg", ".jpeg"):
        from PIL import Image, UnidentifiedImageError

        try:
            with Image.open(io.BytesIO(content)) as image:
                valid = image.width * image.height <= 25_000_000 and image.format == (
                    "PNG" if suffix == ".png" else "JPEG"
                )
                if valid:
                    image.verify()
        except (
            UnidentifiedImageError,
            OSError,
            SyntaxError,
            Image.DecompressionBombError,
        ):
            pass
    else:
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = archive.infolist()
                valid = (
                    {"[Content_Types].xml", "word/document.xml"}
                    <= set(archive.namelist())
                    and len(entries) <= 2000
                    and sum(entry.file_size for entry in entries) <= 50 * 1024 * 1024
                    and not any(entry.flag_bits & 1 for entry in entries)
                )
        except zipfile.BadZipFile:
            pass
    if not valid:
        raise ValueError(
            "The file is invalid, too large to process, or does not match its extension."
        )
    return filename, suffix, settings.ALLOWED_FILES[suffix]


async def process_document(user_id: int, document_id: str, content: bytes, suffix: str):
    try:
        async with _processing:
            # Native parsing has its own hard timeout. Shield and await its worker
            # on cancellation so the semaphore cannot release while it is running.
            task = asyncio.create_task(
                asyncio.to_thread(parse_document, content, suffix)
            )
            try:
                pages = await asyncio.shield(task)
            except asyncio.CancelledError:
                await task
                raise
            async with asyncio.timeout(240):
                chunks = await asyncio.to_thread(chunk_pages, pages)
                vectors = await embed([chunk["content"] for chunk in chunks])
            await store.finish_document(
                user_id,
                document_id,
                chunks,
                vectors,
                None if suffix.lower() == ".docx" else max(page for page, _ in pages),
            )
    except BaseException as exc:
        if isinstance(exc, ValueError):
            message = str(exc)
        else:
            message = "Document processing failed. Please try uploading the file again."
        logging.getLogger(__name__).exception(
            "Document processing failed for %s", document_id
        )
        await store.fail_document(user_id, document_id, message)
        if not isinstance(exc, Exception):
            raise
