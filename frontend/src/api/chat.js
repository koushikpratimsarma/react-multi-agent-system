import {
  getApiUrl,
  getAuthHeaders,
  handleUnauthorized,
} from './client'

/**
 * Sends a message to FastAPI and reads the SSE response.
 */
export async function streamChat({
  message,
  threadId = null,
  mode = 'chat',
  token,
  onEvent,
  signal,
}) {
  if (!token) {
    throw new Error('Authentication token is missing. Please log in.')
  }

  const response = await fetch(getApiUrl('/chat/stream'), {
    method: 'POST',
    headers: getAuthHeaders({
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      message,
      thread_id: threadId,
      mode,
    }),
    signal,
  })

  if (!response.ok) {
    const errorText = await response.text()

    if (response.status === 401) {
      handleUnauthorized()
    }

    throw new Error(
      `Chat request failed (${response.status}): ${errorText}`
    )
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable.')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()

  let buffer = ''

  function processEvent(block) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n')

    if (!data) return

    try {
      const event = JSON.parse(data)
      onEvent?.(event)
    } catch {
      console.warn('Could not parse SSE event:', data)
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()

      buffer += decoder.decode(value || new Uint8Array(), {
        stream: !done,
      })

      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() || ''

      blocks.forEach(processEvent)

      if (done) break
    }

    if (buffer.trim()) {
      processEvent(buffer)
    }
  } finally {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
    }

    reader.releaseLock()
  }
}


export async function steerDeepResearch({ threadId, runId, question }) {
  const response = await fetch(getApiUrl('/deep-research/steer'), {
    method: 'POST', headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ thread_id: threadId, run_id: runId, question }),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.detail || 'Could not add the question.')
  }
  return response.json()
}

export async function approveDeepResearch({
  threadId,
  approved,
  plan = null,
  token,
  onEvent,
  signal,
}) {
  const response = await fetch(
    getApiUrl('/deep-research/approve'),
    {
      method: 'POST',
      headers: getAuthHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        thread_id: threadId,
        approved,
        plan,
      }),
      signal,
    }
  )

  if (!response.ok) {
    const errorText = await response.text()

    if (response.status === 401) {
      handleUnauthorized()
    }

    throw new Error(
      `Deep Research approval failed (${response.status}): ${errorText}`
    )
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable.')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  function processEvent(block) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n')

    if (!data) return

    try {
      const event = JSON.parse(data)
      onEvent?.(event)
    } catch {
      console.warn('Could not parse SSE event:', data)
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()

      buffer += decoder.decode(
        value || new Uint8Array(),
        { stream: !done }
      )

      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() || ''

      blocks.forEach(processEvent)

      if (done) break
    }

    if (buffer.trim()) {
      processEvent(buffer)
    }
  } finally {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
    }

    reader.releaseLock()
  }
}
