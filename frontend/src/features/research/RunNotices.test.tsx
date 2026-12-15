import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RunNotices } from './RunNotices'
import { emptyRun, type RunState } from './model'

function setup(overrides: Partial<RunState>) {
  const actions = { onResume: vi.fn(), onRetry: vi.fn(), onReload: vi.fn() }
  const view = render(
    <RunNotices state={{ ...emptyRun('r'), ...overrides }} elapsed={0} {...actions} />,
  )
  return { ...actions, ...view }
}

describe('one recovery notice per run', () => {
  it('combines an interrupted connection and unconfirmed stop into one honest notice', () => {
    const { onRetry, container } = setup({
      status: 'cancelled',
      connection: 'interrupted',
      cancelAcknowledged: false,
    })
    expect(container.querySelectorAll('.run-notice')).toHaveLength(1)
    expect(screen.getByText('Research interrupted')).toBeVisible()
    expect(screen.getByText(/request may still be running/)).toBeVisible()
    expect(
      screen.queryByText(/Research cancelled|saved checkpoint|Live resume|Stopped receiving/),
    ).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(onRetry).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Restart research' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('shows confirmed cancellation once despite stale connection state', () => {
    setup({ status: 'cancelled', cancelAcknowledged: true, connection: 'offline' })
    expect(screen.getByText('Research cancelled')).toBeVisible()
    expect(screen.queryByText(/interrupted|may still be running|offline/i)).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('does not show stale disconnection notices for a completed report', () => {
    const { container } = setup({ status: 'completed', connection: 'interrupted' })
    expect(container).toBeEmptyDOMElement()
  })

  it('reconnects to a resumable run without starting another attempt', () => {
    const { onResume, onRetry } = setup({
      status: 'running',
      connection: 'interrupted',
      replayUrl: 'https://example.org/events',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(onResume).toHaveBeenCalledTimes(1)
    expect(onRetry).not.toHaveBeenCalled()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('retries loading a conversation instead of starting research', () => {
    const { onReload, onRetry } = setup({ status: 'idle', connection: 'interrupted' })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('shows a failure once when the connection is also interrupted', () => {
    setup({ status: 'failed', connection: 'interrupted', error: 'Service unavailable.' })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Service unavailable.')).toBeVisible()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('does not offer another attempt while reconnecting', () => {
    setup({ status: 'running', connection: 'reconnecting' })
    expect(screen.getByText('Reconnecting...')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
