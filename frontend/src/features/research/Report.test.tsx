import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Report from './Report'
import { emptyRun } from './model'
import { downloadReportPdf } from './reportPdf'

vi.mock('./reportPdf', () => ({ downloadReportPdf: vi.fn() }))

const state = {
  ...emptyRun('report'),
  query: 'Research evidence',
  report: '# Findings\n\nA supported claim. [1]',
  reportKind: 'research' as const,
  status: 'completed' as const,
}

describe('report footer actions', () => {
  beforeEach(() => vi.mocked(downloadReportPdf).mockReset())

  it('places copy and PDF download after the report and copies readable response text', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const { container } = render(<Report state={state} onSource={vi.fn()} />)
    const body = container.querySelector('.report-content')!
    const sources = container.querySelector('.report-sources')!
    const actions = container.querySelector('.report-actions')!
    expect(body.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sources.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('.report-toolbar button')).toBeNull()
    expect(screen.getByRole('button', { name: 'Copy response' })).not.toHaveTextContent(
      'Copy response',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Copy response' }))
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('Findings\n\nA supported claim. [1]'),
    )
    expect(screen.getByRole('button', { name: 'Download report (PDF)' })).toBeVisible()
  })

  it('shows progress, prevents duplicate exports, and allows retry after export failure', async () => {
    let fail: (error: Error) => void = () => {}
    vi.mocked(downloadReportPdf).mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject
        }),
    )
    render(<Report state={state} onSource={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download report (PDF)' }))
    await waitFor(() => expect(downloadReportPdf).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Preparing PDF' })).toBeDisabled()
    fail(new Error('PDF generation failed'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not download the PDF')
    vi.mocked(downloadReportPdf).mockResolvedValueOnce(undefined)
    fireEvent.click(screen.getByRole('button', { name: 'Download report (PDF)' }))
    await waitFor(() => expect(downloadReportPdf).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})

it('waits for streaming to finish and then copies the entire final answer', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const view = render(<Report state={{ ...state, status: 'running' }} onSource={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Copy response' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Copy response' }))
  expect(writeText).not.toHaveBeenCalled()
  view.rerender(
    <Report
      state={{ ...state, report: state.report + '\n\nFinal paragraph.' }}
      onSource={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Copy response' }))
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      'Findings\n\nA supported claim. [1]\n\nFinal paragraph.',
    ),
  )
})
