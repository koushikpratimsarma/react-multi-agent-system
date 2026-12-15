import { describe, expect, it } from 'vitest'
import { buildReportPdf } from './reportPdf'
import { emptyRun } from './model'

describe('PDF report content', () => {
  it('preserves rich content and appends evidence without exporting unsafe HTML or links', () => {
    const state = {
      ...emptyRun('pdf'),
      query: 'Evidence review',
      report: [
        '# Findings',
        '**Important** evidence [1]. See [primary evidence](https://example.org/evidence).',
        '| Method | Finding |\n| --- | --- |\n| A | Supported |',
        '- First finding',
        '- Second finding',
        '> A quoted limitation.',
        '[Unsafe](javascript:alert%281%29)',
        '<script>doNotExport()</script>',
      ].join('\n\n'),
      sources: {
        evidence: {
          id: 'evidence',
          title: 'Primary evidence',
          url: 'https://example.org/evidence',
        },
      },
      sourceOrder: ['evidence'],
    }
    const definition = buildReportPdf(state)
    const content = JSON.stringify(definition.content)
    expect(content).toContain('Important')
    expect(content).toContain('Supported')
    expect(content).toContain('"headerRows":1')
    expect(content).toContain('First finding')
    expect(content).toContain('https://example.org/evidence')
    expect(content).toContain('[1]')
    expect(content).toContain('Sources')
    expect(content).not.toContain('javascript:')
    expect(content).not.toContain('doNotExport')
    const nodes: unknown[] = [definition.content]
    const links: string[] = []
    while (nodes.length) {
      const node = nodes.pop()
      if (node && typeof node === 'object') {
        const value = node as Record<string, unknown>
        if (typeof value.link === 'string') {
          // pdfmake drops link/style properties on nested inline text arrays.
          expect(typeof value.text).toBe('string')
          links.push(value.link)
        }
        nodes.push(...Object.values(value))
      }
    }
    expect(links.filter((url) => url === 'https://example.org/evidence')).toHaveLength(2)
    expect(definition.info?.title).toBe('Evidence review')
  })

  it('preserves an existing sources section without appending duplicates', () => {
    const state = {
      ...emptyRun('pdf'),
      report: '# Findings\n\nEvidence.\n\n## Sources\n\n[Source](https://example.org)',
      sources: {
        evidence: { id: 'evidence', title: 'Extra source', url: 'https://example.org/extra' },
      },
      sourceOrder: ['evidence'],
    }
    const content = JSON.stringify(buildReportPdf(state).content)
    expect(content.match(/Sources/g)).toHaveLength(1)
    expect(content).toContain('https://example.org/')
    expect(content).not.toContain('Extra source')
  })
})

it('keeps a bare arXiv reference clickable in the PDF', () => {
  const definition = buildReportPdf({ ...emptyRun('pdf'), report: 'A finding [arXiv:2507.21046].' })
  expect(JSON.stringify(definition.content)).toContain('"link":"https://arxiv.org/abs/2507.21046"')
})
