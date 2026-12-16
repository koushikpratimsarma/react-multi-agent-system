"""Direct document parsing checks and opt-in OCR with cached OCRia-nano weights."""

import os
import unittest
from io import BytesIO

import fitz
from docx import Document

from documents.parsers import parse_document


class DirectDocxParsingTests(unittest.TestCase):
    def test_reads_paragraphs_tables_and_headers_without_office_conversion(self):
        document = Document()
        document.sections[0].header.paragraphs[0].text = "Document header"
        document.add_paragraph("First finding with caf\u00e9.")
        table = document.add_table(rows=2, cols=2)
        table.cell(0, 0).text = "Method"
        table.cell(0, 1).text = "Result"
        table.cell(1, 0).text = "Direct parsing"
        table.cell(1, 1).text = "Available"
        document.add_paragraph("Final finding.")
        document.sections[0].footer.paragraphs[0].text = "Document footer"
        content = BytesIO()
        document.save(content)
        pages = parse_document(content.getvalue(), ".docx")
        self.assertEqual(len(pages), 1)
        text = pages[0][1]
        for value in (
            "Document header",
            "caf\u00e9",
            "Method\tResult",
            "Direct parsing\tAvailable",
            "Final finding.",
            "Document footer",
        ):
            self.assertIn(value, text)
        self.assertLess(text.index("First finding"), text.index("Method"))
        self.assertLess(text.index("Available"), text.index("Final finding"))

    def test_empty_and_invalid_docx_have_actionable_errors(self):
        content = BytesIO()
        Document().save(content)
        with self.assertRaisesRegex(ValueError, "no readable text"):
            parse_document(content.getvalue(), ".docx")
        with self.assertRaisesRegex(ValueError, "could not be read"):
            parse_document(b"not a DOCX", ".docx")


class DirectPdfParsingTests(unittest.TestCase):
    def test_native_pdf_keeps_physical_page_numbers(self):
        with fitz.open() as document:
            document.new_page().insert_text((60, 70), "Evidence from the first page.")
            document.new_page().insert_text(
                (60, 70), "Limitations appear on the second page."
            )
            pages = parse_document(document.tobytes(), ".pdf")
        self.assertEqual([number for number, _ in pages], [1, 2])
        self.assertIn("second page", pages[1][1])

    def test_total_page_limit_is_not_silently_truncated(self):
        with fitz.open() as document:
            for number in range(101):
                document.new_page(width=100, height=100).insert_text(
                    (10, 20), str(number)
                )
            content = document.tobytes()
        with self.assertRaisesRegex(ValueError, "at most 100"):
            parse_document(content, ".pdf")


@unittest.skipUnless(
    os.getenv("RUN_DOCUMENT_PARSER_TESTS"),
    "Set RUN_DOCUMENT_PARSER_TESTS with OCRia-nano weights cached",
)
class NativeDocumentParsingTests(unittest.TestCase):
    def test_image_ocr_extracts_text(self):
        with fitz.open() as document:
            page = document.new_page(width=700, height=200)
            page.insert_text((40, 100), "Research evidence 2026", fontsize=30)
            image = page.get_pixmap(matrix=fitz.Matrix(2, 2)).tobytes("png")
        pages = parse_document(image, ".png")
        self.assertIn("research evidence", pages[0][1].lower())


if __name__ == "__main__":
    unittest.main()
