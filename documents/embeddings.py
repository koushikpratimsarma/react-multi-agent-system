"""Shared, lazy CPU MiniLM embeddings for uploads and retrieval queries."""

import asyncio
import math
from threading import Lock

from documents import settings

_model = None
_model_lock = Lock()
_inference_lock = Lock()


def get_model():
    """Reuse one model per process; prefer the cache populated during Docker build."""
    global _model
    with _model_lock:
        if _model is None:
            from sentence_transformers import SentenceTransformer

            options = {"revision": settings.EMBEDDING_REVISION, "device": "cpu"}
            try:
                _model = SentenceTransformer(
                    settings.EMBEDDING_MODEL, local_files_only=True, **options
                )
            except OSError:
                _model = SentenceTransformer(settings.EMBEDDING_MODEL, **options)
    return _model


def token_offsets(text: str) -> list[tuple[int, int]]:
    # Fast tokenizers mutate truncation settings; share the inference lock.
    with _inference_lock:
        return get_model().tokenizer(
            text,
            add_special_tokens=False,
            return_offsets_mapping=True,
            truncation=False,
            return_attention_mask=False,
            verbose=False,
        )["offset_mapping"]


def _embed(texts: list[str]) -> list[list[float]]:
    # Serialize native inference, including workers finishing after cancellation.
    with _inference_lock:
        vectors = (
            get_model()
            .encode(
                texts,
                batch_size=16,
                normalize_embeddings=True,
                convert_to_numpy=True,
                show_progress_bar=False,
            )
            .tolist()
        )
    if len(vectors) != len(texts) or any(
        len(vector) != settings.EMBEDDING_DIMENSIONS
        or not all(math.isfinite(value) for value in vector)
        or not any(vector)
        for vector in vectors
    ):
        raise ValueError("MiniLM must return finite, nonzero 384-dimensional vectors.")
    return vectors


async def embed(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    return await asyncio.to_thread(_embed, texts)
