import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { Sparkles } from 'lucide-react'
import { getCurrentUser, loginUser, registerUser } from '../../api/auth'
export const userSchema = z.object({ id: z.union([z.number(), z.string()]), username: z.string() })
export type User = z.infer<typeof userSchema>
export function Login({ onUser }: { onUser: (user: User) => void }) {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (register) {
        const value: unknown = await registerUser(username, password)
        const data = z.object({ access_token: z.string(), user: userSchema }).parse(value)
        localStorage.setItem('access_token', data.access_token)
        onUser(data.user)
      } else {
        await loginUser(username, password)
        onUser(userSchema.parse(await getCurrentUser(localStorage.getItem('access_token'))))
      }
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : 'Unable to sign in. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-card">
        <span className="hero-symbol">
          <Sparkles size={26} />
        </span>
        <p className="eyebrow">FOLLOW THE EVIDENCE</p>
        <h1>{register ? 'Start your research.' : 'Welcome to Research.'}</h1>
        <p className="muted">Clear answers. A visible path to every finding.</p>
        <form onSubmit={submit}>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
            minLength={register ? 3 : 1}
            maxLength={32}
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? 'Connecting…' : register ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button
          className="text-button auth-switch"
          onClick={() => {
            setRegister((value) => !value)
            setError('')
          }}
        >
          {register ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>
        {import.meta.env.DEV && (
          <a className="mock-link" href="?mock=1">
            Explore the mock research replay
          </a>
        )}
      </div>
    </main>
  )
}
