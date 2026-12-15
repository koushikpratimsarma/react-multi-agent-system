"""Read Word paragraphs and tables directly, without office conversion."""

from io import BytesIO

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph


def _text_blocks(container):
    for block in container.iter_inner_content():
        if isinstance(block, Paragraph):
            if block.text.strip():
                yield block.text.strip()
        elif isinstance(block, Table):
            for row in block.rows:
                yield "\t".join("\n".join(_text_blocks(cell)) for cell in row.cells)


def parse_docx(content: bytes) -> list[tuple[int, str]]:
    try:
        document = Document(BytesIO(content))
        headers, footers = [], []
        for section in document.sections:
            for header in (section.header, section.first_page_header, section.even_page_header):
                if not header.is_linked_to_previous:
                    headers.extend(_text_blocks(header))
            for footer in (section.footer, section.first_page_footer, section.even_page_footer):
                if not footer.is_linked_to_previous:
                    footers.extend(_text_blocks(footer))
        text = "\n\n".join([*headers, *_text_blocks(document), *footers]).strip()
    except Exception as exc:
        raise ValueError("This DOCX could not be read. Repair it or export it as PDF.") from exc
    if not text:
        raise ValueError("This DOCX contains no readable text. Export it as PDF or upload its images.")
    # DOCX pagination depends on the Word renderer; 1 is an internal text group.
    return [(1, text)]
