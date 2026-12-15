import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { remarkSourceReferences } from './remarkSourceReferences'
import type { Nodes } from 'mdast'
import {
  canonicalUrl,
  domain,
  safeUrl,
  resolveSource,
  sourceNumber,
  type RunState,
  type Source,
} from './model'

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
      source: citationSource(state, citation.sourceId),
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

export function citationSource(state: Pick<ReportData, 'sources' | 'aliases'>, sourceId: string) {
  const known = resolveSource(state, sourceId)
  if (known) return known
  const url = safeUrl(sourceId)
  return url ? { id: sourceId, url, title: domain(url) } : undefined
}

export function sourceAppendix(text: string): { sources: Source[]; numbered: Map<number, Source> } {
  const sources = new Map<string, Source>()
  const numbered = new Map<number, Source>()
  if (!text.trim()) return { sources: [], numbered }
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkSourceReferences)
  const tree = parser.runSync(parser.parse(text))
  const definitions = new Map(
    tree.children
      .filter((node) => node.type === 'definition')
      .map((node) => [node.identifier.toLowerCase(), node.url]),
  )
  const plain = (node: Nodes): string =>
    node.type === 'text' || node.type === 'inlineCode'
      ? node.value
      : 'children' in node
        ? node.children.map(plain).join('')
        : ''
  const collect = (node: Nodes, target: Map<string, Source>) => {
    if (node.type === 'code' || node.type === 'inlineCode' || node.type === 'html') return
    const raw =
      node.type === 'link' || node.type === 'definition'
        ? node.url
        : node.type === 'linkReference'
          ? definitions.get(node.identifier.toLowerCase())
          : undefined
    const url = raw ? safeUrl(raw) : undefined
    if (url) {
      const label = plain(node).trim()
      target.set(canonicalUrl(url), {
        id: url,
        url,
        title: label && !/^\d+$/.test(label) ? label : domain(url),
      })
    }
    if ('children' in node) node.children.forEach((child) => collect(child, target))
  }
  collect(tree, sources)
  const ambiguous = new Set<number>()
  for (const node of tree.children) {
    if (node.type !== 'list' || !node.ordered) continue
    node.children.forEach((item, index) => {
      const links = new Map<string, Source>()
      collect(item, links)
      const number = (node.start ?? 1) + index
      if (links.size !== 1 || number < 1 || ambiguous.has(number)) return
      const source = [...links.values()][0]
      const previous = numbered.get(number)
      if (previous && canonicalUrl(previous.url) !== canonicalUrl(source.url)) {
        numbered.delete(number)
        ambiguous.add(number)
      } else numbered.set(number, source)
    })
  }
  return { sources: [...sources.values()], numbered }
}

export function withSourceAppendix(
  data: ReportData,
  appendix: ReturnType<typeof sourceAppendix>,
): ReportData {
  const sources = { ...data.sources }
  const sourceOrder = [...data.sourceOrder]
  const citations = { ...data.citations }
  for (const source of appendix.sources) {
    if (
      Object.values(sources).some((known) => canonicalUrl(known.url) === canonicalUrl(source.url))
    )
      continue
    sources[source.id] = source
    sourceOrder.push(source.id)
  }
  for (const [number, source] of appendix.numbered) {
    if (!citations[number]) {
      const known = Object.values(sources).find(
        (item) => canonicalUrl(item.url) === canonicalUrl(source.url),
      )
      citations[number] = { number, sourceId: known?.id ?? source.id, fromReport: true }
    }
  }
  return { ...data, sources, sourceOrder, citations }
}
