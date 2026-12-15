"""Shared paragraph attribution instructions and retrieved-source metadata."""

from urllib.parse import urlsplit

PARAGRAPH_CITATION_POLICY = """
PARAGRAPH SOURCE ATTRIBUTION
- End every factual paragraph and factual list item based on external evidence
  with one or more supporting Markdown links: [Source title](exact source URL).
  In mixed-source paragraphs, cite each claim beside its supporting sentence.
- Use the exact URLs returned by tools or supplied with research findings.
  Include a URL in every citation; bare reference numbers such as [1] are insufficient.
  Bare paper identifiers such as [arXiv:2507.21046] also need their exact paper URL.
- Use inline source links, not Markdown footnotes such as [^1] and footnote definitions.
- Attribute each paragraph to the specific sources supporting that paragraph.
  Do not attach the same bundle of sources to unrelated paragraphs.
- Preserve paragraph citations when summarizing or combining specialist findings.
  A sources list at the bottom does not replace citations beside the claims.
- For tables, explain and cite the evidence for each row in nearby prose.
- For uploaded documents, include the filename and page in the link label and
  preserve the supplied authenticated document URL. DOCX sources use passage
  numbers rather than physical page numbers; keep those supplied locations.
- Never invent sources, source URLs, supporting quotations or claim-to-source links.
  If evidence is missing, state the limitation and omit unverified factual detail.
- Clearly identify your own analysis and cite its factual premises. Greetings,
  clarification questions and descriptions of your own process need no citation.
"""


def retrieved_source(event: dict) -> dict | None:
    """Keep bounded provenance from actual source events, excluding credentials."""
    if event.get("event_type") != "source" or not isinstance(event.get("source"), dict):
        return None
    source = event["source"]
    url = source.get("url")
    if not isinstance(url, str):
        return None
    try:
        parsed = urlsplit(url)
        if (
            parsed.scheme not in ("http", "https")
            or not parsed.hostname
            or parsed.username
            or parsed.password
        ):
            return None
    except ValueError:
        return None
    title = source.get("title")
    record = {"url": url, "title": title[:400] if isinstance(title, str) else url}
    snippet = source.get("snippet")
    if isinstance(snippet, str) and snippet.strip():
        record["snippet"] = snippet[:600]
    return record
