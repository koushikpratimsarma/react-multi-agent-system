"""Dispatch uploads to their local document parser."""


def parse_document(content: bytes, suffix: str) -> list[tuple[int, str]]:
    if suffix.lower() == ".docx":
        from documents.parsers.docx_parser import parse_docx

        return parse_docx(content)
    from documents.parsers.liteparse_parser import parse_document as parse_with_ocr

    return parse_with_ocr(content, suffix)
