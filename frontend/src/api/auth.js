import { apiRequest, getApiUrl } from './client'

// Register a new user
export async function registerUser(username, password) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username, password }),
  })
}

// Login an existing user
export async function loginUser(username, password) {
  const formData = new URLSearchParams()
  formData.append('username', username)
  formData.append('password', password)

  const response = await fetch(getApiUrl('/api/auth/login'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formData,
  })

  if (!response.ok) {
    const errorText = await response.text()

    let message = 'Login failed'

    try {
      const errorData = JSON.parse(errorText)
      message = errorData.detail || message
    } catch {
      message = errorText || message
    }

    throw new Error(message)
  }

  const data = await response.json()

  localStorage.setItem('access_token', data.access_token)

  return data
}

// Get current logged-in user
export async function getCurrentUser(token) {
  return apiRequest('/api/auth/me', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}