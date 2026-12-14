import { resolveSource, sourceNumber, type RunState, type Source } from './model'

export function reportReferences(state: ReportData) {
  const entries = new Map<number, { number: number; source?: Source }>()
  for (const id of state.sourceOrder) {
    const source = state.sources[id]
    const number = sourceNumber(state, source)
    entries.set(number, { number, source })
  }
  for (const citation of Object.values(state.citations))
    entries.set(citation.number, {
      number: citation.number,
      source: resolveSource(state, citation.sourceId),
    })
  for (const match of state.report.matchAll(/\[(\d+)\](?!\()/g)) {
    const number = Number(match[1])
    if (!entries.has(number)) entries.set(number, { number })
  }
  return [...entries.values()].sort((a, b) => a.number - b.number)
}
export function reportMarkdown(state: ReportData) {
  return state.report
}
export function splitResponse(text: string) {
  const matches = [
    ...text.matchAll(
      /^(?:#{1,6}\s+|\*\*)(?:sources|references(?:\s+(?:and|&)\s+sources)?|citations)(?:\*\*)?\s*:?\s*$/gim,
    ),
  ]
  const heading = matches.at(-1)
  if (!heading || /^#{1,6}\s+\S/m.test(text.slice(heading.index + heading[0].length)))
    return { body: text, sources: '' }
  return {
    body: text.slice(0, heading.index).trimEnd(),
    sources: text.slice(heading.index + heading[0].length).trim(),
  }
}

export type ReportData = Pick<
  RunState,
  'report' | 'sources' | 'sourceOrder' | 'aliases' | 'citations'
>
