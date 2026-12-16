"""Pinned MiniLM embeddings with a small, CPU-only ONNX runtime."""

import asyncio
from threading import Lock

from documents import settings

_tokenizer = None
_load_lock = Lock()
_inference_lock = Lock()


def _model_file(filename: str) -> str:
    from huggingface_hub import hf_hub_download
    from huggingface_hub.errors import LocalEntryNotFoundError

    options = {
        "repo_id": settings.EMBEDDING_MODEL,
        "revision": settings.EMBEDDING_REVISION,
    }
    try:
        return hf_hub_download(filename=filename, local_files_only=True, **options)
    except LocalEntryNotFoundError:
        return hf_hub_download(filename=filename, **options)


def cache_model():
    """Download only the pinned tokenizer and quantized model during image build."""
    _model_file("tokenizer.json")
    _model_file(settings.EMBEDDING_ONNX_FILE)


def get_tokenizer():
    global _tokenizer
    with _load_lock:
        if _tokenizer is None:
            from tokenizers import Tokenizer

            _tokenizer = Tokenizer.from_file(_model_file("tokenizer.json"))
            _tokenizer.no_truncation()
            _tokenizer.no_padding()
    return _tokenizer


def get_model():
    """Create a small session for one embedding job; release it before OCR."""
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    return ort.InferenceSession(
        _model_file(settings.EMBEDDING_ONNX_FILE),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )


def token_offsets(text: str) -> list[tuple[int, int]]:
    with _inference_lock:
        return get_tokenizer().encode(text, add_special_tokens=False).offsets


def _embed(texts: list[str]) -> list[list[float]]:
    import numpy as np

    vectors = []
    # One passage at a time bounds inference memory independently of file length.
    with _inference_lock:
        tokenizer = get_tokenizer()
        model = get_model()
        input_names = {item.name for item in model.get_inputs()}
        for text in texts:
            encoded = tokenizer.encode(text)
            ids = encoded.ids[: settings.EMBEDDING_MAX_TOKENS]
            if len(encoded.ids) > settings.EMBEDDING_MAX_TOKENS:
                ids[-1] = tokenizer.token_to_id("[SEP]")
            input_ids = np.asarray([ids], dtype=np.int64)
            inputs = {
                "input_ids": input_ids,
                "attention_mask": np.ones_like(input_ids),
                "token_type_ids": np.zeros_like(input_ids),
            }
            outputs = model.run(
                None,
                {key: value for key, value in inputs.items() if key in input_names},
            )
            if not outputs:
                raise ValueError("MiniLM returned no token embeddings.")
            hidden = np.asarray(outputs[0], dtype=np.float32)
            if hidden.shape != (1, len(ids), settings.EMBEDDING_DIMENSIONS):
                raise ValueError(
                    "MiniLM must return complete 384-dimensional token embeddings."
                )
            # There is no padding in these single-passage batches: mean pooling
            # includes all real tokens, matching the original MiniLM model.
            vector = hidden[0].mean(axis=0)
            norm = np.linalg.norm(vector)
            if not np.isfinite(vector).all() or not np.isfinite(norm) or norm <= 0:
                raise ValueError("MiniLM must return finite, nonzero embeddings.")
            vectors.append((vector / norm).tolist())
    return vectors


def _embedding_job(texts: list[str]) -> list[list[float]]:
    try:
        return _embed(texts)
    finally:
        # ORT sessions and native DOCX allocations are already out of scope.
        # Return released allocator pages to the OS before an OCR worker starts.
        import gc
        import sys

        with _inference_lock:
            gc.collect()
            if sys.platform == "linux":
                import ctypes

                trim = getattr(ctypes.CDLL(None), "malloc_trim", None)
                if trim is not None:
                    trim(0)


async def embed(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    return await asyncio.to_thread(_embedding_job, texts)
