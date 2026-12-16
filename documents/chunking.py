"""Token-bounded chunks that preserve original text and source page groups."""

from documents.embeddings import get_tokenizer, token_offsets
from documents.settings import EMBEDDING_MAX_TOKENS, MAX_CHUNKS


def chunk_pages(
    pages: list[tuple[int, str]], size: int = 224, overlap: int = 32
) -> list[dict]:
    budget = EMBEDDING_MAX_TOKENS - get_tokenizer().num_special_tokens_to_add(False)
    if not 0 <= overlap < size <= budget:
        raise ValueError(
            "Chunk size must fit MiniLM; overlap must be smaller than size."
        )
    chunks = []
    for page, text in pages:
        text = text.strip()
        offsets = token_offsets(text)
        for start in range(0, len(offsets), size - overlap):
            end = min(start + size, len(offsets))
            content = text[offsets[start][0] : offsets[end - 1][1]].strip()
            if content:
                chunks.append({"page": page, "content": content})
                if len(chunks) > MAX_CHUNKS:
                    raise ValueError(
                        "This document is too large to index. Upload a shorter document."
                    )
            if end == len(offsets):
                break
    return chunks
