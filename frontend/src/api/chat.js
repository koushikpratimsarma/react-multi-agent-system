
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

/**
 * Sends a message to FastAPI and reads the SSE response.
 */
export async function streamChat({
  message,
  threadId = null,
  token,
  onEvent,
}) {
  if (!API_BASE_URL) {
    throw new Error('VITE_API_BASE_URL is not configured.')
  }

  if (!token) {
    throw new Error('Authentication token is missing. Please log in.')
  }

  const response = await fetch(`${API_BASE_URL}/chat/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message,
      thread_id: threadId,
    }),
  })

  if (!response.ok) {
    const errorText = await response.text()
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
    reader.releaseLock()
  }
}
