"""Bounded local document parsing. Models are prepared outside request handling."""

from pathlib import Path
from tempfile import TemporaryDirectory

from liteparse import LiteParse

from documents.settings import MAX_PAGES, OCR_BACKEND


def parse_document(content: bytes, suffix: str) -> list[tuple[int, str]]:
    if suffix.lower() == ".pdf":
        import fitz

        with fitz.open(stream=content, filetype="pdf") as document:
            if len(document) > MAX_PAGES:
                raise ValueError(f"Documents can contain at most {MAX_PAGES} pages.")
            pages = [
                (index + 1, page.get_text().strip())
                for index, page in enumerate(document)
            ]
            if pages and all(text for _, text in pages):
                return pages

    # Temporary files keep the original type and are removed after parsing.
    with TemporaryDirectory(prefix="gyanesh-document-") as directory:
        path = Path(directory) / ("document" + suffix)
        path.write_bytes(content)
        with LiteParse(
            ocr_backend=OCR_BACKEND,
            max_pages=MAX_PAGES + 1,
            output_format="markdown",
            extract_blocks=True,
            # Bound raster memory: 150 DPI uses a quarter of the pixels of 300 DPI.
            dpi=150,
            pool_size=1,
            parse_timeout=90,
            num_workers=1,
            quiet=True,
            ocr_failure_fatal=True,
        ) as parser:
            result = parser.parse(path)
        if result.total_pages > MAX_PAGES:
            raise ValueError(f"Documents can contain at most {MAX_PAGES} pages.")
        if result.page_errors:
            raise ValueError(
                "Some pages could not be read. Repair or split the document and upload again."
            )
        pages = [
            (page.page_num, page.markdown or page.text)
            for page in result.pages
            if (page.markdown or page.text).strip()
        ]
        if not pages:
            raise ValueError(
                "No readable text was found. Use a clearer scan or a text-based document."
            )
        return pages
