import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ToolCard } from './ToolCard'
import type { Tool } from './model'

it('keeps messages, results and sources inside the collapsed step until clicked', async () => {
  const tool: Tool = {
    callId: 'search',
    name: 'tavily_web_search',
    summary: 'Searching for evidence',
    input: { query: 'urban cooling evidence' },
    status: 'success',
    retries: [],
    progress: 'Search request completed',
    output: 'Verified search output',
    resultCount: 5,
  }
  const onSource = vi.fn()
  const { container } = render(
    <ToolCard
      tool={tool}
      now={0}
      onInspect={vi.fn()}
      onSource={onSource}
      sources={[{ id: 's', title: 'Source', url: 'https://example.org/evidence' }]}
    />,
  )
  const details = container.querySelector('details')!
  expect(details).not.toHaveAttribute('open')
  expect(container.querySelector('article')!.children).toHaveLength(1)
  expect(screen.getByText('Search request completed')).not.toBeVisible()
  expect(screen.getByText('5 results')).not.toBeVisible()
  expect(screen.getByText('Verified search output')).not.toBeVisible()
  await userEvent.click(screen.getByText('Web search'))
  expect(details).toHaveAttribute('open')
  expect(screen.getByText('Search request completed')).toBeVisible()
  expect(screen.getByText('5 results')).toBeVisible()
  expect(screen.getByText('Verified search output')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'example.org' }))
  expect(onSource).toHaveBeenCalledWith('s')
  await userEvent.click(screen.getByText('Web search'))
  expect(screen.getByText('5 results')).not.toBeVisible()
})

it('shows a concise failed state while keeping the full error inside the disclosure', async () => {
  const tool: Tool = {
    callId: 'failed',
    name: 'fetch_url',
    summary: 'Reading a source',
    status: 'error',
    retries: [],
    error: 'The source returned HTTP 503. Please retry.',
  }
  render(<ToolCard tool={tool} sources={[]} now={0} onInspect={vi.fn()} onSource={vi.fn()} />)
  expect(screen.getByText('Failed')).toBeVisible()
  expect(screen.getByText(tool.error!)).not.toBeVisible()
  await userEvent.click(screen.getByText('Read webpage'))
  expect(screen.getByText(tool.error!)).toBeVisible()
})
