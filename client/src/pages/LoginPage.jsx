import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import LoadingState from '../components/LoadingState.jsx'
import InstallPrompt from '../components/InstallPrompt.jsx'
import { useAuth } from '../app/useAuth.js'

export default function LoginPage() {
  const { user, loading, login } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const redirectTarget = getRedirectTarget(location.state?.from)

  if (loading) {
    return (
      <div className="boot-screen">
        <LoadingState message="Checking your session…" />
      </div>
    )
  }

  if (user) {
    return <Navigate replace to={redirectTarget} />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      await login(username, password)
      navigate(redirectTarget, { replace: true })
    } catch (loginError) {
      setError(loginError?.message || 'Unable to sign in. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <main className="login-shell">
      <section className="login-brand-panel" aria-label="SolarFlow">
        <div className="login-brand-top">
          <div className="brand-mark large">S</div>
          <div>
            <strong>solarflow</strong>
            <span>Operations hub</span>
          </div>
        </div>
        <div className="login-brand-copy">
          <p className="eyebrow">Solar installation management</p>
          <h1>Run the whole business from one calm workspace.</h1>
          <p>
            Stock, customers, quotations, invoicing, installations, and warranties —
            all in one place.
          </p>
        </div>
        <p className="login-brand-footer">Internal access only.</p>
      </section>

      <section className="login-form-panel">
        <div className="login-card">
          <p className="eyebrow">Welcome back</p>
          <h2>Sign in to SolarFlow</h2>
          <p className="muted">Use your administrator username and password.</p>

          <form className="login-form" onSubmit={handleSubmit}>
            <label className="form-field">
              <span>Username</span>
              <input
                autoComplete="username"
                autoFocus
                disabled={submitting}
                name="username"
                onChange={(event) => setUsername(event.target.value)}
                required
                type="text"
                value={username}
              />
            </label>

            <label className="form-field">
              <span>Password</span>
              <input
                autoComplete="current-password"
                disabled={submitting}
                name="password"
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>

            {error ? (
              <p className="form-error" role="alert">{error}</p>
            ) : null}

            <button className="primary-button login-submit" disabled={submitting} type="submit">
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="login-hint">
            Access is limited to the business owner. There is no self-registration.
          </p>

          <div className="login-install">
            <InstallPrompt />
          </div>
        </div>
      </section>
    </main>
  )
}

function getRedirectTarget(from) {
  if (!from?.pathname) {
    return '/'
  }

  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
}
