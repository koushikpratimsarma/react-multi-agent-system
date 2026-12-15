import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Report from './Report'
import { emptyRun, eventSchema, reduceBatch } from './model'
import { citationSource, sourceAppendix, withSourceAppendix } from './reportContent'

it('recovers an explicit reference URL without inventing source metadata', () => {
  const source = citationSource(emptyRun('r'), 'https://example.org/research')
  expect(source).toMatchObject({ url: 'https://example.org/research', title: 'example.org' })
  expect(citationSource(emptyRun('r'), 'unknown-reference')).toBeUndefined()
})

it('maps a numbered bibliography and leaves ambiguous bibliography items unresolved', () => {
  const appendix = sourceAppendix(
    '1. [Study](https://example.org/study)\n2. [A](https://example.org/a) and [B](https://example.org/b)',
  )
  const data = withSourceAppendix(
    { ...emptyRun('r'), report: 'Study finding [1]. Unknown claim [2].' },
    appendix,
  )
  expect(citationSource(data, data.citations[1].sourceId)?.title).toBe('Study')
  expect(data.citations[2]).toBeUndefined()
})

it('shows horizontal source chips and a small preview with the original link', () => {
  const state = {
    ...emptyRun('r'),
    status: 'completed' as const,
    report: 'A study finding [1].\n\n## Sources\n\n1. [Study](https://example.org/study)',
  }
  const { container } = render(<Report state={state} onSource={vi.fn()} />)
  expect(container.textContent).not.toMatch(
    /metadata unavailable|unambiguous source|backend supplies/i,
  )
  fireEvent.click(container.querySelector('.report-sources > summary')!)
  expect(container.querySelector('.report-source-strip')).toBeInTheDocument()
  expect(container.querySelector('.report-sources ol')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Source 1: Study' }))
  expect(screen.getByRole('link', { name: 'Open original' })).toHaveAttribute(
    'href',
    'https://example.org/study',
  )
  expect(screen.queryByRole('button', { name: 'Inspect source' })).toBeNull()
})

it('does not assign a missing citation to an unrelated discovered source', () => {
  const state = reduceBatch(emptyRun('r'), [
    eventSchema.parse({
      id: '1',
      runId: 'r',
      seq: 1,
      at: 1,
      type: 'report_delta',
      text: 'An unknown claim [1].',
    }),
    eventSchema.parse({
      id: '2',
      runId: 'r',
      seq: 2,
      at: 2,
      type: 'source_found',
      source: { id: 'unrelated', title: 'Other evidence', url: 'https://example.org/other' },
    }),
  ])
  const { container } = render(<Report state={state} onSource={vi.fn()} />)
  fireEvent.click(container.querySelector('.report-sources > summary')!)
  fireEvent.click(screen.getByRole('button', { name: 'Source 1: Link unavailable' }))
  expect(screen.getByText('Original link unavailable')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Open original' })).toBeNull()
  const paragraph = container.querySelector('.report-content > p')!
  expect(
    within(paragraph as HTMLElement).getByRole('button', { name: /original link unavailable/ }),
  ).toBeInTheDocument()
})

it('closes the preview when opening a known source in the evidence inspector', () => {
  const inspect = vi.fn()
  const state = reduceBatch(emptyRun('r'), [
    eventSchema.parse({
      id: '1',
      runId: 'r',
      seq: 1,
      at: 1,
      type: 'source_found',
      source: { id: 'known', title: 'Known study', url: 'https://example.org/study' },
    }),
    eventSchema.parse({
      id: '2',
      runId: 'r',
      seq: 2,
      at: 2,
      type: 'report_delta',
      text: 'Finding. [Study](https://example.org/study)',
    }),
  ])
  const { container } = render(<Report state={state} onSource={inspect} />)
  fireEvent.click(container.querySelector('.report-sources > summary')!)
  fireEvent.click(screen.getByRole('button', { name: 'Source 1: Known study' }))
  fireEvent.click(screen.getByRole('button', { name: 'Inspect source' }))
  expect(inspect).toHaveBeenCalledWith('known', 1)
  expect(screen.queryByRole('dialog', { name: 'Source 1 preview' })).toBeNull()
})
