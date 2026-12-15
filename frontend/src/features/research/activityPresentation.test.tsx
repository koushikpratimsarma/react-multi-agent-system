import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ToolCard } from './ToolCard'
import { Sources } from './Sources'
import Report from './Report'
import { emptyRun, type Tool } from './model'

describe('user-facing research activity', () => {
  it.each(['tavily_web_search', 'exa_news_search', 'Tavily', 'Exa'])(
    'keeps %s out of expanded activity and the inspector',
    (name) => {
      const tool: Tool = {
        callId: 'call',
        name,
        summary: 'Searching with ' + name,
        input: { query: 'city cooling evidence', api_key: 'internal-config' },
        status: 'success',
        output: name + ' found relevant evidence',
        retries: [name + ' temporarily unavailable'],
        progress: name + ' complete',
        resultCount: 3,
      }
      const state = { ...emptyRun('history:r'), tools: { call: tool } }
      const { container } = render(
        <>
          <ToolCard tool={tool} sources={[]} now={0} onInspect={vi.fn()} onSource={vi.fn()} />
          <Sources
            state={state}
            selectedTool="call"
            tab="activity"
            onTab={vi.fn()}
            onSource={vi.fn()}
          />
        </>,
      )
      fireEvent.click(screen.getByText('Web search', { selector: '.tool-name' }))
      expect(screen.getByRole('heading', { name: 'Web search' })).toBeVisible()
      expect(container.querySelector('.tool-summary')).toHaveTextContent('city cooling evidence')
      expect(container.querySelector('.activity-query')).toHaveTextContent('city cooling evidence')
      expect(container.textContent).not.toMatch(/tavily|exa|api_key|internal-config|raw lifecycle/i)
      expect(container.querySelector('.json-view')).toBeNull()
    },
  )
})

describe('final report downloads', () => {
  it('does not offer a download for a greeting even in research mode', () => {
    render(
      <Report
        state={{
          ...emptyRun('greeting'),
          query: 'hi',
          report: 'Hello! What would you like to explore?',
          status: 'completed',
        }}
        onSource={vi.fn()}
      />,
    )
    expect(screen.getByText('Hello! What would you like to explore?')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Download report/ })).not.toBeInTheDocument()
  })

  it('offers a download for completed historical research only', () => {
    const state = {
      ...emptyRun('history:r'),
      report: 'Final findings.',
      reportKind: 'research' as const,
      status: 'running' as const,
    }
    const view = render(<Report state={state} onSource={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Download report/ })).not.toBeInTheDocument()
    view.rerender(<Report state={{ ...state, status: 'completed' }} onSource={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Download report/ })).toBeVisible()
    view.rerender(<Report state={{ ...state, status: 'completed' }} chat onSource={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Download report/ })).not.toBeInTheDocument()
  })
})
