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
EMBEDDING_ONNX_FILE = "onnx/model_quint8_avx2.onnx"
EMBEDDING_MAX_TOKENS = 256
OCR_BACKEND = os.getenv("DOCUMENT_OCR_BACKEND", "ocria-nano")
ALLOWED_FILES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}
