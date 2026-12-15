"""Document feature limits and local embedding configuration."""

import os

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_DOCUMENTS = 5
MAX_PAGES = 100
MAX_CHUNKS = 400
# Keep this model and vector width in sync; model changes require reindexing.
EMBEDDING_DIMENSIONS = 384
EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
EMBEDDING_REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
QDRANT_URL = os.getenv("QDRANT_URL", "http://localhost:6333")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY", "")
QDRANT_COLLECTION = os.getenv("QDRANT_COLLECTION", "gyanesh_documents")
OCR_BACKEND = os.getenv("DOCUMENT_OCR_BACKEND", "ocria-nano")
ALLOWED_FILES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}
