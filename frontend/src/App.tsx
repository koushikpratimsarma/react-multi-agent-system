import { lazy, Suspense, useEffect, useState } from 'react'
import { getCurrentUser } from './api/auth'
import { Login, userSchema, type User } from './features/research/Login'
const Workspace = lazy(() => import('./features/research/Workspace'))
import { PaneBoundary } from './features/research/primitives'
export default function App() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true)
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('mock') || url.searchParams.has('speed')) {
      url.searchParams.delete('mock')
      url.searchParams.delete('speed')
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    }
    let active = true
    const unauthorized = () => {
      setUser(null)
      setLoading(false)
    }
    window.addEventListener('auth:unauthorized', unauthorized)
    const token = localStorage.getItem('access_token')
    if (!token) {
      setLoading(false)
      return () => {
        active = false
        window.removeEventListener('auth:unauthorized', unauthorized)
      }
    }
    void getCurrentUser(token)
      .then((value: unknown) => {
        if (active) setUser(userSchema.parse(value))
      })
      .catch(() => {
        if (active) localStorage.removeItem('access_token')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      window.removeEventListener('auth:unauthorized', unauthorized)
    }
  }, [])
  function logout() {
    localStorage.removeItem('access_token')
    setUser(null)
  }
  if (loading) return <Loading />
  if (!user) return <Login onUser={setUser} />
  return (
    <PaneBoundary name="Research workspace">
      <Suspense fallback={<Loading />}>
        <Workspace
          key={String(user.id)}
          owner={String(user.id)}
          username={user.username}
          onLogout={logout}
        />
      </Suspense>
    </PaneBoundary>
  )
}
function Loading() {
  return (
    <div className="auth-page" role="status">
      <div className="auth-card">
        <p className="eyebrow">OPENING YOUR WORKSPACE</p>
        <div className="skeleton" />
        <div className="skeleton short" />
        <p className="muted">Checking your session…</p>
      </div>
    </div>
  )
}
