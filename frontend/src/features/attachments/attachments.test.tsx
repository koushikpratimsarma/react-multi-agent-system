import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { documentLink } from './EvidenceLink'
import { getApiUrl } from '../../api/client'
import { useAttachments } from './useAttachments'
import * as api from './api'

describe('document links', () => {
  it('recognizes only document URLs on the configured API origin', () => {
    const id = '705a0fc7-75ab-4dd4-b837-875e18c8fc02'
    expect(
      documentLink(
        new URL(getApiUrl('/api/documents/' + id + '/content?page=4'), location.origin).href,
      ),
    ).toEqual({ id, page: 4 })
    expect(
      documentLink('https://untrusted.example/api/documents/' + id + '/content'),
    ).toBeUndefined()
    expect(documentLink('https://example.org/report.pdf')).toBeUndefined()
  })
})
describe('attachments', () => {
  it('keeps failed uploads visible and blocks submission until removed', async () => {
    vi.spyOn(api, 'upload').mockRejectedValue(new Error('File could not be parsed.'))
    const { result } = renderHook(() => useAttachments())
    await act(() => result.current.add([new File(['%PDF-1.7'], 'notes.pdf')]))
    expect(result.current.items[0].status).toBe('failed')
    expect(result.current.blocked).toBe(true)
    await act(() => result.current.remove(result.current.items[0]))
    expect(result.current.blocked).toBe(false)
  })
  it('rejects unsupported files before uploading', async () => {
    const upload = vi.spyOn(api, 'upload')
    const { result } = renderHook(() => useAttachments())
    await act(() => result.current.add([new File(['text'], 'notes.exe')]))
    expect(result.current.error).toContain('PDF, DOCX, PNG or JPEG')
    expect(upload).not.toHaveBeenCalled()
  })
  it('uses server IDs only after indexing is ready and clears a new draft', async () => {
    const id = '705a0fc7-75ab-4dd4-b837-875e18c8fc02'
    vi.spyOn(api, 'upload').mockResolvedValue({
      id,
      filename: 'notes.pdf',
      media_type: 'application/pdf',
      size: 8,
      status: 'ready',
      error: null,
      pages: 1,
    })
    const { result } = renderHook(() => useAttachments())
    await act(() => result.current.add([new File(['%PDF-1.7'], 'notes.pdf')]))
    await waitFor(() => expect(result.current.documentIds).toEqual([id]))
    act(() => result.current.clear())
    expect(result.current.items).toEqual([])
  })
})

describe('sent attachments', () => {
  const document = {
    id: '705a0fc7-75ab-4dd4-b837-875e18c8fc02',
    filename: 'notes.pdf',
    media_type: 'application/pdf',
    size: 8,
    status: 'ready' as const,
    error: null,
    pages: 1,
  }
  it('moves ready files out of the draft without deleting them or offering stale removal', async () => {
    vi.spyOn(api, 'upload').mockResolvedValue(document)
    vi.spyOn(api, 'list').mockResolvedValue([document])
    const remove = vi.spyOn(api, 'remove').mockResolvedValue()
    const { result, rerender } = renderHook(
      ({ threadId }: { threadId?: string }) => useAttachments(threadId),
      {
        initialProps: { threadId: undefined as string | undefined },
      },
    )
    await act(() => result.current.add([new File(['%PDF-1.7'], document.filename)]))
    const staleDraftItem = result.current.items[0]
    let submitted
    act(() => {
      submitted = result.current.consume()
    })
    expect(submitted).toEqual([{ id: document.id, filename: document.filename }])
    expect(result.current.items).toEqual([])
    expect(result.current.documentIds).toEqual([])
    rerender({ threadId: 'saved-chat' })
    await act(() => result.current.refresh())
    expect(result.current.items).toEqual([])
    await act(() => result.current.remove(staleDraftItem))
    expect(remove).not.toHaveBeenCalled()
  })
  it('removes only an unsent draft without unlinking conversation documents', async () => {
    vi.spyOn(api, 'upload').mockResolvedValue(document)
    const remove = vi.spyOn(api, 'remove').mockResolvedValue()
    const { result } = renderHook(() => useAttachments('saved-chat'))
    await act(() => result.current.add([new File(['%PDF-1.7'], document.filename)]))
    await act(() => result.current.remove(result.current.items[0]))
    expect(remove).toHaveBeenCalledExactlyOnceWith(document.id)
  })
  it('allows re-uploading files whose saved index needs rebuilding', async () => {
    vi.spyOn(api, 'list').mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({
        ...document,
        id: 'old-' + i,
        status: 'failed' as const,
      })),
    )
    const upload = vi.spyOn(api, 'upload').mockResolvedValue(document)
    const { result } = renderHook(() => useAttachments('saved-chat'))
    await act(() => result.current.refresh())
    expect(result.current.atLimit).toBe(false)
    await act(() => result.current.add([new File(['%PDF-1.7'], 'updated.pdf')]))
    expect(upload).toHaveBeenCalledOnce()
    expect(result.current.error).toBe('')
    expect(result.current.items[0].status).toBe('ready')
  })
  it('counts sent files toward the conversation limit without showing them as drafts', async () => {
    const files = Array.from({ length: 5 }, (_, i) => ({ ...document, id: 'file-' + i }))
    vi.spyOn(api, 'list').mockResolvedValue(files)
    const upload = vi.spyOn(api, 'upload')
    const { result } = renderHook(() => useAttachments('saved-chat'))
    await act(() => result.current.refresh())
    expect(result.current.atLimit).toBe(true)
    expect(result.current.items).toEqual([])
    await act(() => result.current.add([new File(['%PDF-1.7'], 'another.pdf')]))
    expect(result.current.error).toContain('five files')
    expect(upload).not.toHaveBeenCalled()
  })
})
