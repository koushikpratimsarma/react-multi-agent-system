import type { Tool } from './model'

export function activityLabel(name: string): string {
  if (/document|retriev/i.test(name)) return 'Search documents'
  if (/arxiv|academic/i.test(name)) return 'Academic search'
  if (/search|tavily|exa/i.test(name)) return 'Web search'
  if (/pdf/i.test(name)) return 'Read PDF'
  if (/crawl|fetch|read/i.test(name)) return 'Read webpage'
  if (/code|python/i.test(name)) return 'Analyze data'
  return 'Research step'
}

// Keep provider identifiers in the event model; present readable labels in the UI.
export function activityText(value: string): string {
  return value
    .replace(/\b(?:ask_retrieval_agent|search_documents)\b/gi, 'Search documents')
    .replace(/\b(?:tavily|exa)(?:[_ -](?:web|news))?(?:[_ -]search)?\b/gi, 'Web search')
    .replace(/\b(?:arxiv_search|academic_search)\b/gi, 'Academic search')
    .replace(/\b(?:crawl_html_page|fetch_url)\b/gi, 'Read webpage')
    .replace(/\bextract_pdf_text\b/gi, 'Read PDF')
}

export function activityQuery(tool: Tool): string | undefined {
  return typeof tool.input?.query === 'string' ? tool.input.query : undefined
}
