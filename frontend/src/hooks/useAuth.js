
import { useState, useEffect } from 'react'
import { getCurrentUser } from '../api/auth'

function useAuth() {
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)

  useEffect(() => {
    async function checkAuth() {
      const token = localStorage.getItem('access_token')

      if (!token) {
        setAuthLoading(false)
        return
      }

      try {
        const currentUser = await getCurrentUser(token)
        setUser(currentUser)
      } catch (error) {
        localStorage.removeItem('access_token')
        setUser(null)
      } finally {
        setAuthLoading(false)
      }
    }

    checkAuth()
  }, [])

  function handleLogout() {
    localStorage.removeItem('access_token')
    setUser(null)
  }

  return {
    user,
    setUser,
    authLoading,
    handleLogout,
  }
}

export default useAuth
