import { lazy, Suspense, useEffect, useState } from 'react'
import { getCurrentUser } from './api/auth'
import { Login, userSchema, type User } from './features/research/Login'
import Workspace from './features/research/Workspace'
import { PaneBoundary } from './features/research/primitives'
const NormalChat = lazy(async () => {
  await import('./app.css')
  return import('./App.jsx')
})
export default function App() {
  const params = new URLSearchParams(location.search)
  const mock =
    params.get('mock') === '1' &&
    (import.meta.env.DEV ||
      import.meta.env.MODE === 'mock' ||
      import.meta.env.VITE_ENABLE_MOCK_REPLAY === 'true')
  if (params.get('view') !== 'research' && !mock)
    return (
      <PaneBoundary name="Chat">
        <Suspense fallback={<Loading />}>
          <NormalChat />
        </Suspense>
      </PaneBoundary>
    )
  return <ResearchApp mock={mock} />
}
function ResearchApp({ mock }: { mock: boolean }) {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(!mock)
  useEffect(() => {
    if (mock) return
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
  }, [mock])
  function logout() {
    localStorage.removeItem('access_token')
    setUser(null)
  }
  if (loading) return <Loading />
  if (!mock && !user) return <Login onUser={setUser} />
  return (
    <PaneBoundary name="Research workspace">
      <Workspace
        key={mock ? 'mock' : String(user!.id)}
        mode={mock ? 'mock' : 'live'}
        owner={mock ? 'demo' : String(user!.id)}
        username={mock ? 'Research explorer' : user!.username}
        onLogout={logout}
      />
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
