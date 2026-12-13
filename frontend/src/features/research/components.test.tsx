import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ToolCard } from './ToolCard'
import { CitationChip } from './Citation'
import { Sources } from './Sources'
import Report from './Report'
import { emptyRun, reduceBatch } from './model'
import { mockEvents } from './fixtures'
describe('research components', () => {
  it('expands a tool card with input and output while retaining retry history', async () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    const inspect = vi.fn()
    render(
      <ToolCard
        tool={state.tools['fetch-1']}
        sources={[]}
        now={Date.now()}
        onInspect={inspect}
        onSource={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByText('fetch url'))
    expect(screen.getByText('Errors & retries')).toBeVisible()
    expect(screen.getAllByText(/HTTP 429/)[0]).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Open activity inspector' }))
    expect(inspect).toHaveBeenCalledWith('fetch-1')
    await userEvent.click(screen.getByText('Input arguments & raw event data'))
    expect(await screen.findByRole('button', { name: 'Copy raw JSON' })).toBeVisible()
    expect(document.querySelector('.json-view pre code')).not.toBeNull()
    expect(document.querySelector('.json-view pre code')).toHaveTextContent('input')
    expect(document.querySelector('.json-view pre code')).toHaveTextContent('https://')
  })
  it('opens a citation popover and selects its precise source', async () => {
    const select = vi.fn(),
      source = { id: 's', url: 'https://example.org', title: 'Primary evidence' }
    render(
      <CitationChip
        number={1}
        source={source}
        citation={{ number: 1, sourceId: 's', passage: 'The exact supporting passage.' }}
        onSelect={select}
      />,
    )
    await userEvent.hover(screen.getByRole('button', { name: /Citation 1/ }))
    expect(await screen.findByText('The exact supporting passage.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open original' })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    )
    await userEvent.click(screen.getByRole('button', { name: /Citation 1/ }))
    expect(select).toHaveBeenCalledWith('s', 1)
  })
  it('shows unresolved citations and reconciles metadata after rerender', async () => {
    const props = { number: 9, onSelect: vi.fn() }
    const view = render(<CitationChip {...props} />)
    await userEvent.click(screen.getByRole('button', { name: /Citation 9/ }))
    expect(await screen.findByText('Source 9 is pending')).toBeVisible()
    view.rerender(
      <CitationChip
        {...props}
        source={{ id: 's', url: 'https://example.org', title: 'Late metadata' }}
      />,
    )
    expect(screen.getByText('Late metadata')).toBeVisible()
  })
  it('highlights the selected source and displays exact support with citation counts', () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    render(
      <Sources
        state={state}
        selectedSource="epa"
        tab="sources"
        onTab={vi.fn()}
        onSource={vi.fn()}
      />,
    )
    const source = screen.getByRole('article', { name: /Source 1/ })
    expect(source).toHaveClass('selected')
    expect(within(source).getByText('EXACT SUPPORTING PASSAGE')).toBeVisible()
    expect(within(source).getByText('Cited 2 times')).toBeVisible()
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter sources' }), {
      target: { value: 'unmatched' },
    })
    expect(screen.getByText('No matching sources')).toBeVisible()
  })
  it('renders an explicit empty-source state', () => {
    render(<Sources state={emptyRun('r')} tab="sources" onTab={vi.fn()} onSource={vi.fn()} />)
    expect(screen.getByText('Evidence starts here')).toBeVisible()
  })
  it('sanitizes model HTML and scripts while preserving clickable citations', async () => {
    const state = reduceBatch(emptyRun('r'), mockEvents('r'))
    state.report = 'Claim. [1]\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))'
    const { container } = render(<Report state={state} onSource={vi.fn()} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(screen.getByRole('button', { name: /Citation 1/ })).toBeVisible()
  })
})

it('does not add placeholder report text to an empty cancelled response', () => {
  const view = render(
    <Report state={{ ...emptyRun('r'), status: 'cancelled' }} onSource={vi.fn()} />,
  )
  expect(view.container).toBeEmptyDOMElement()
})
