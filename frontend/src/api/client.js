export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || ''

export function getApiUrl(path) {
  return `${API_BASE_URL}${path}`
}

// Get stored JWT token
export function getAuthToken() {
  const token = localStorage.getItem('access_token')

  if (!token) {
    throw new Error('Authentication token is missing. Please log in.')
  }

  return token
}

// Build authentication headers
export function getAuthHeaders(headers = {}) {
  return {
    ...headers,
    Authorization: `Bearer ${getAuthToken()}`,
  }
}

// Common HTTP request handler
export async function apiRequest(path, options = {}) {
  const response = await fetch(getApiUrl(path), options)

  if (!response.ok) {
    const errorText = await response.text()

    let message = errorText || `Request failed (${response.status})`

    try {
      const errorData = JSON.parse(errorText)
      message = errorData.detail || message
    } catch {
      // Keep the original error text
    }

    throw new Error(message)
  }

  return response.json()
}
// Handle expired or invalid authentication sessions
export function handleUnauthorized() {
  localStorage.removeItem('access_token')

  window.dispatchEvent(
    new Event('auth:unauthorized')
  )
}