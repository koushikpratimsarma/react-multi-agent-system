
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

// Get authenticated user's conversations
export async function getConversations() {
  const token = localStorage.getItem('access_token')

  const response = await fetch(`${API_BASE_URL}/conversations`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    throw new Error('Failed to load conversations')
  }

  return response.json()
}

// Get messages from a specific conversation
export async function getConversationMessages(threadId) {
  const token = localStorage.getItem('access_token')

  const response = await fetch(
    `${API_BASE_URL}/conversations/${threadId}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )

  if (!response.ok) {
    throw new Error('Failed to load conversation messages')
  }

  return response.json()
}

// Delete a specific conversation
export async function deleteConversation(threadId) {
  const token = localStorage.getItem('access_token')

  const response = await fetch(
    `${API_BASE_URL}/conversations/${threadId}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )

  if (!response.ok) {
    throw new Error('Failed to delete conversation')
  }

  return response.json()
}
