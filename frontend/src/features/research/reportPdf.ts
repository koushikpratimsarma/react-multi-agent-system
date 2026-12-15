import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { remarkSourceReferences } from './remarkSourceReferences'
import type { Definition, Nodes, Root } from 'mdast'
import type { Content, ContentText, TDocumentDefinitions } from 'pdfmake/interfaces'
import { AGENT_NAME } from './branding'
import type { RunState } from './model'
import { reportReferences, splitResponse } from './reportContent'

function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}

function documentContent(root: Root): Content[] {
  const definitions = new Map<string, Definition>()
  for (const node of root.children)
    if (node.type === 'definition') definitions.set(node.identifier.toLowerCase(), node)

  function inline(node: Nodes): ContentText[] {
    if (node.type === 'html') return []
    if (node.type === 'text') return [{ text: node.value }]
    if (node.type === 'break') return [{ text: '\n' }]
    if (node.type === 'inlineCode') return [{ text: node.value, background: '#eef1f5' }]
    if (node.type === 'image' || node.type === 'imageReference')
      return [{ text: '[Image: ' + (node.alt || 'omitted from report') + ']', italics: true }]
    if (!('children' in node)) return []
    const text = node.children.flatMap(inline)
    if (node.type === 'strong') return text.map((item) => ({ ...item, bold: true }))
    if (node.type === 'emphasis') return text.map((item) => ({ ...item, italics: true }))
    if (node.type === 'delete') return text.map((item) => ({ ...item, decoration: 'lineThrough' }))
    if (node.type === 'link' || node.type === 'linkReference') {
      const url =
        node.type === 'link' ? node.url : definitions.get(node.identifier.toLowerCase())?.url
      const link = url ? safeLink(url) : undefined
      return text.map((item) => ({
        ...item,
        ...(link ? { link, color: '#354da1', decoration: 'underline' as const } : {}),
      }))
    }
    return text
  }

  function block(node: Nodes): Content[] {
    switch (node.type) {
      case 'paragraph':
        return [{ text: inline(node), margin: [0, 0, 0, 9] }]
      case 'heading':
        return [
          {
            text: inline(node),
            fontSize: [23, 17, 13, 11, 10, 10][node.depth - 1],
            bold: true,
            color: '#17233b',
            margin: [0, node.depth === 1 ? 8 : 15, 0, 8],
            headlineLevel: node.depth,
          },
        ]
      case 'list': {
        const items = node.children.map((item) => ({
          stack: [
            ...(typeof item.checked === 'boolean' ? [{ text: item.checked ? '[x]' : '[ ]' }] : []),
            ...item.children.flatMap(block),
          ],
        }))
        if (!items.length) return []
        return [
          node.ordered
            ? { ol: items, start: node.start || 1, margin: [0, 0, 0, 10] }
            : { ul: items, margin: [0, 0, 0, 10] },
        ]
      }
      case 'blockquote':
        return [
          {
            stack: node.children.flatMap(block),
            margin: [12, 5, 0, 10],
            color: '#536079',
            italics: true,
          },
        ]
      case 'code':
        return [
          {
            text: node.value,
            fontSize: 9,
            lineHeight: 1.15,
            background: '#f3f5f8',
            preserveLeadingSpaces: true,
            wordBreak: 'break-all',
            margin: [0, 4, 0, 12],
          },
        ]
      case 'table': {
        const columns = Math.max(...node.children.map((row) => row.children.length))
        if (!columns) return []
        return [
          {
            table: {
              headerRows: 1,
              widths: Array.from({ length: columns }, () => '*'),
              body: node.children.map((row, rowIndex) =>
                Array.from({ length: columns }, (_, index) => ({
                  text: row.children[index] ? inline(row.children[index]) : '',
                  bold: rowIndex === 0,
                  fillColor: rowIndex === 0 ? '#eef1f7' : undefined,
                  alignment: node.align?.[index] || 'left',
                  margin: [3, 5, 3, 5],
                })),
              ),
            },
            layout: 'lightHorizontalLines',
            fontSize: columns > 4 ? 8 : 9,
            wordBreak: 'break-all',
            margin: [0, 5, 0, 13],
          },
        ]
      }
      case 'thematicBreak':
        return [{ text: '____________________________', color: '#c8cfdb', margin: [0, 5, 0, 10] }]
      default:
        return []
    }
  }

  return root.children.flatMap(block)
}

export function buildReportPdf(state: RunState): TDocumentDefinitions {
  const sources = splitResponse(state.report).sources
    ? ''
    : reportReferences(state)
        .map(
          ({ number, source }) =>
            '[' +
            number +
            '] ' +
            (source ? source.title + ' - ' + source.url : 'Original link not provided.'),
        )
        .join('\n\n')
  const markdown = state.report + (sources ? '\n\n## Sources\n\n' + sources : '')
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkSourceReferences)
  const root = parser.runSync(parser.parse(markdown))
  const content = documentContent(root)
  const title = state.query.trim() || 'Research report'
  return {
    info: { title, author: AGENT_NAME, subject: 'Deep Research report' },
    pageSize: 'A4',
    pageMargins: [44, 45, 44, 48],
    defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.35 },
    content: [
      {
        text: AGENT_NAME + ' | Research report',
        color: '#63718a',
        fontSize: 9,
        margin: [0, 0, 0, 12],
      },
      ...(root.children[0]?.type === 'heading'
        ? []
        : [{ text: title, fontSize: 23, bold: true, margin: [0, 0, 0, 15] } as Content]),
      ...content,
    ],
    footer: (page, pages) => ({
      text: AGENT_NAME + '  |  ' + page + ' / ' + pages,
      alignment: 'center',
      color: '#63718a',
      fontSize: 8,
      margin: [0, 15, 0, 0],
    }),
  }
}

export async function downloadReportPdf(state: RunState): Promise<void> {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ])
  pdfMake.addVirtualFileSystem(fonts)
  const filename =
    state.query
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 80)
      .replace(/^-|-$/g, '') || 'research-report'
  await pdfMake.createPdf(buildReportPdf(state)).download(filename + '.pdf')
}
