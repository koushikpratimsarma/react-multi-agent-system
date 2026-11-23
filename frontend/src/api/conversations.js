import { apiRequest, getAuthHeaders } from './client'

// Get authenticated user's conversations
export async function getConversations() {
  return apiRequest('/conversations', {
    headers: getAuthHeaders(),
  })
}

// Get messages from a specific conversation
export async function getConversationMessages(threadId) {
  return apiRequest(`/conversations/${threadId}`, {
    headers: getAuthHeaders(),
  })
}

// Delete a specific conversation
export async function deleteConversation(threadId) {
  return apiRequest(`/conversations/${threadId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  })
}