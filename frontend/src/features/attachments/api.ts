import { getApiUrl, getAuthHeaders, handleUnauthorized } from '../../api/client'
import { z } from 'zod'

const documentSchema = z.object({
  id: z.string().uuid(),
  filename: z.string(),
  media_type: z.string(),
  size: z.number(),
  status: z.enum(['processing', 'ready', 'failed']),
  error: z.string().nullable(),
  pages: z.number().nullable(),
})
export type DocumentFile = z.infer<typeof documentSchema>

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(getApiUrl('/api/documents' + path), {
    ...options,
    headers: getAuthHeaders(),
  })
  if (response.status === 401) handleUnauthorized()
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(
      typeof data.detail === 'string' ? data.detail : 'Could not access the document. Try again.',
    )
  }
  return response
}

export async function upload(file: File, signal: AbortSignal) {
  const body = new FormData()
  body.append('file', file)
  return documentSchema.parse(await (await request('', { method: 'POST', body, signal })).json())
}
export async function status(id: string, signal: AbortSignal) {
  return documentSchema.parse(await (await request('/' + id, { signal })).json())
}
export async function list(threadId: string) {
  return z
    .array(documentSchema)
    .parse(await (await request('?thread_id=' + encodeURIComponent(threadId))).json())
}
export async function remove(id: string, threadId?: string) {
  await request('/' + id + (threadId ? '?thread_id=' + encodeURIComponent(threadId) : ''), {
    method: 'DELETE',
  })
}
export async function original(id: string) {
  return request('/' + id + '/content')
}
