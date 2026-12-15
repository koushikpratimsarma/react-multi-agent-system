import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { emptyRun, eventSchema, reduceBatch, resolveSource, sourceNumber } from './model'
import { reportMarkdown, reportReferences } from './reportContent'
import { Sources } from './Sources'
import { mockEvents } from './fixtures'
const event = (seq: number, data: Record<string, unknown>) =>
  eventSchema.parse({ id: 'extra:' + seq, runId: 'r', seq, at: seq, ...data })
describe('claim and reference integrity', () => {
  it('reserves unresolved numbers instead of implying discovery-order support', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, { type: 'report_delta', text: 'Unknown support [1].' }),
      event(2, {
        type: 'source_found',
        source: { id: 's', title: 'Discovered source', url: 'https://example.org' },
      }),
    ])
    expect(sourceNumber(state, state.sources.s)).toBe(2)
    expect(
      reportReferences(state).find((reference) => reference.number === 1)?.source,
    ).toBeUndefined()
  })
  it('preserves both reference numbers when one canonical source supports multiple claims', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, {
        type: 'source_found',
        source: { id: 's', title: 'Primary source', url: 'https://example.org' },
      }),
      event(2, { type: 'citation_added', number: 1, sourceId: 's', passage: 'First passage' }),
      event(3, { type: 'citation_added', number: 7, sourceId: 's', passage: 'Second passage' }),
      event(4, { type: 'report_delta', text: 'First claim [1]. Second claim [7].' }),
    ])
    expect(state.sourceOrder).toHaveLength(1)
    expect(reportMarkdown(state)).toBe('First claim [1]. Second claim [7].')
    expect(reportReferences(state).map((reference) => reference.number)).toEqual([1, 7])
  })
  it('reconciles explicit Markdown reference URLs before source metadata arrives', () => {
    const state = reduceBatch(emptyRun('r'), [
      event(1, {
        type: 'report_delta',
        text: 'Evidence [3].\n\n[3]: https://example.org/evidence',
      }),
      event(2, {
        type: 'source_found',
        source: { id: 's', title: 'Evidence', url: 'https://example.org/evidence' },
      }),
    ])
    expect(resolveSource(state, state.citations[3].sourceId)?.id).toBe('s')
    expect(state.citations[3].passage).toBeUndefined()
  })
  it('shows the passage for the selected claim rather than the first citation on that source', () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    state.citations[3] = {
      number: 3,
      sourceId: 'epa',
      passage: 'A different supporting passage for a different claim.',
    }
    render(
      <Sources
        state={state}
        selectedSource="epa"
        selectedCitation={3}
        tab="sources"
        onTab={vi.fn()}
        onSource={vi.fn()}
      />,
    )
    expect(screen.getByText('A different supporting passage for a different claim.')).toBeVisible()
  })
})

it('keeps each paragraph linked to its own sources and never assigns unrelated evidence', async () => {
  const { default: Report } = await import('./Report')
  const { fireEvent, within } = await import('@testing-library/react')
  const inspect = vi.fn()
  const state = reduceBatch(emptyRun('r'), [
    event(1, {
      type: 'source_found',
      source: {
        id: 'web',
        title: 'Primary web evidence',
        url: 'https://example.org/evidence',
      },
    }),
    event(2, {
      type: 'source_found',
      source: {
        id: 'file',
        title: 'report.pdf - Page 4',
        url: 'https://app.example/api/documents/owned/content?page=4',
      },
    }),
    event(3, {
      type: 'report_snapshot',
      reportKind: 'research',
      text:
        'First documented finding. [Primary web evidence](https://example.org/evidence)\n\n' +
        'A file-specific finding. [report.pdf, page 4](https://app.example/api/documents/owned/content?page=4)\n\n' +
        'Comparison uses both sources. [Web](https://example.org/evidence) [File](https://app.example/api/documents/owned/content?page=4)\n\n' +
        'A limitation without supplied evidence.',
    }),
    event(4, { type: 'run_completed' }),
  ])
  const { container } = render(<Report state={state} onSource={inspect} />)
  const paragraphs = container.querySelectorAll('.report-content > p')
  expect(paragraphs).toHaveLength(4)
  expect(
    within(paragraphs[0] as HTMLElement).getAllByRole('button', { name: /Citation/ }),
  ).toHaveLength(1)
  expect(
    within(paragraphs[1] as HTMLElement).getAllByRole('button', { name: /Citation/ }),
  ).toHaveLength(1)
  expect(
    within(paragraphs[2] as HTMLElement).getAllByRole('button', { name: /Citation/ }),
  ).toHaveLength(2)
  expect(
    within(paragraphs[3] as HTMLElement).queryByRole('button', { name: /Citation/ }),
  ).toBeNull()
  fireEvent.click(
    within(paragraphs[0] as HTMLElement).getByRole('button', { name: /Primary web evidence/ }),
  )
  expect(inspect).toHaveBeenLastCalledWith('web', 1)
  fireEvent.click(
    within(paragraphs[1] as HTMLElement).getByRole('button', { name: /report.pdf - Page 4/ }),
  )
  expect(inspect).toHaveBeenLastCalledWith('file', 2)
})

it('links arXiv references without changing code examples or explicit links', async () => {
  const { default: Report } = await import('./Report')
  const report =
    'Research [arXiv:2507.21046] and version [arXiv:2507.21046v2].\n\n' +
    '`[arXiv:2507.21046]`\n\n' +
    '[Paper page](https://arxiv.org/abs/2507.21046)\n\n' +
    '[arXiv:2519.12345]'
  const { container } = render(
    <Report state={{ ...emptyRun('r'), status: 'completed', report }} onSource={vi.fn()} />,
  )
  expect(screen.getByRole('link', { name: 'arXiv:2507.21046' })).toHaveAttribute(
    'href',
    'https://arxiv.org/abs/2507.21046',
  )
  expect(screen.getByRole('link', { name: 'arXiv:2507.21046v2' })).toHaveAttribute(
    'href',
    'https://arxiv.org/abs/2507.21046v2',
  )
  expect(container.querySelector('code')!.textContent).toBe('[arXiv:2507.21046]')
  expect(screen.getByRole('link', { name: 'Paper page' })).toHaveAttribute(
    'href',
    'https://arxiv.org/abs/2507.21046',
  )
  expect(screen.getByText('[arXiv:2519.12345]')).toBeVisible()
})

it('removes footnotes and retains their actual source links beside the claims', async () => {
  const { default: Report } = await import('./Report')
  const report =
    'A supported claim[^1]. A related claim[^1].\n\n[^1]: Evidence from [the original](https://example.org/evidence).'
  const { container } = render(
    <Report state={{ ...emptyRun('r'), status: 'completed', report }} onSource={vi.fn()} />,
  )
  expect(
    container.querySelectorAll('sup, [data-footnotes], a[data-footnote-backref]'),
  ).toHaveLength(0)
  expect(screen.queryByText('Footnotes')).toBeNull()
  expect(screen.getAllByRole('link', { name: 'the original' })).toHaveLength(2)
  for (const link of screen.getAllByRole('link', { name: 'the original' }))
    expect(link).toHaveAttribute('href', 'https://example.org/evidence')
})
