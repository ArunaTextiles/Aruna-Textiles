import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
  passwordProblem,
  resendConfirmation,
  sendCode,
  sendPasswordReset,
  signInWithPassword,
  signUp,
  verifyCode,
} from '../lib/auth'
import { forwardIfPending, rememberDestination } from '../lib/destination'
import OtpInput from './OtpInput'

type Mode = 'signin' | 'signup' | 'forgot' | 'code' | 'code-verify' | 'sent'

// Spec: cap OTP verification at 5 attempts, then force a fresh code.
const MAX_OTP_ATTEMPTS = 5

const Arrow = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)

// Polished sign-in / sign-up card (21st.dev-style): centred, soft card, quiet type,
// one clear primary action. Handles email + password, create account, forgot, OTP code,
// and magic-link confirmation. Supabase Auth issues the JWT the checkout API verifies.
export default function SignIn({
  title = 'Welcome to Aruna',
  intro = 'Sign in or create an account to check out, save your bag and follow your orders.',
  onDone,
  initialMode = 'signin',
}: {
  title?: string
  intro?: string
  onDone?: (user: { id: string; email?: string } | null) => void
  initialMode?: Mode
}) {
  const { setUser, ensure } = useAuth()
  const nav = useNavigate()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [f, setF] = useState({ name: '', email: '', password: '', confirm: '', code: '' })
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cooldown, setCooldown] = useState(0)
  // spec: max 5 OTP checks per code — then the shopper must request a fresh one
  const [otpTries, setOtpTries] = useState(0)

  // ?passwordReset=success (arrived from the reset flow): one-time confirmation notice
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).get('passwordReset')) return
    const u = new URL(window.location.href); u.searchParams.delete('passwordReset')
    window.history.replaceState(null, '', u.pathname + u.search)
    setNotice('Your password has been reset. Sign in with your new password.')
  }, [])

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: k === 'code' ? e.target.value.replace(/\D/g, '') : e.target.value }))

  // While this card gates a flow (checkout / account), remember the page the shopper was on,
  // so that finishing auth with an EMAIL LINK (which lands them on the link's base URL)
  // carries them forward here instead of to the homepage.
  useEffect(() => { rememberDestination() }, [])
  useEffect(() => { ensure() }, [ensure])
  useEffect(() => {
    if (!cooldown) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const go = (m: Mode) => { setMode(m); setError(''); setNotice(''); if (m !== 'code-verify') setOtpTries(0) }
  const emailOk = () => /^\S+@\S+\.\S+$/.test(f.email.trim())
  const attempt = async (fn: () => Promise<unknown>) => {
    setError('')
    setBusy(true)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.') } finally { setBusy(false) }
  }
  const done = (u: { id: string; email?: string } | null) => {
    if (!u) { setUser(null); onDone?.(null); return }
    setUser({ id: u.id, email: u.email || '', name: (u as { user_metadata?: { full_name?: string } }).user_metadata?.full_name })
    onDone?.(u)
    // Resume the journey: if a destination was remembered (checkout gate, or a reset
    // that bounced them to the sign-in page), carry them back to it now. No-op when
    // they're already on that page or there's nothing pending.
    forwardIfPending(nav)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (mode !== 'code-verify' && !emailOk()) return setError('Please enter a valid email address.')
    if (mode === 'signin') {
      if (!f.password) return setError('Enter your password.')
      return attempt(async () => {
        // Kridhya pattern: a failed sign-in stays on the sign-in screen and offers the next
        // steps (create account / reset password / one-time code) rather than auto-switching.
        done(await signInWithPassword(f.email, f.password))
      })
    }
    if (mode === 'signup') {
      if (!f.name.trim()) return setError('Please enter your name.')
      const p = passwordProblem(f.password)
      if (p) return setError(p)
      if (f.password !== f.confirm) return setError('The two passwords don’t match.')
      return attempt(async () => {
        try {
          const r = await signUp({ name: f.name, email: f.email, password: f.password })
          if (r.user) return done(r.user)
          setMode('sent')
          setNotice(`We’ve sent a confirmation link to ${f.email.trim()}. Open it — you’ll land right back on this page and be signed in automatically.`)
          setCooldown(60)
        } catch (e) {
          const m = e instanceof Error ? e.message : ''
          if (m.startsWith('An account with this email')) {
            // already registered: keep the email + password they just typed, offer sign-in instead
            go('signin')
            setNotice('This email is already registered with Aruna. Sign in with your password below instead.')
            return
          }
          throw e
        }
      })
    }
    if (mode === 'forgot') {
      return attempt(async () => {
        await sendPasswordReset(f.email)
        setMode('sent')
        setNotice(`If an account exists for ${f.email.trim()}, we’ve emailed a link to set a new password.`)
        setCooldown(60)
      })
    }
    if (mode === 'code') {
      return attempt(async () => {
        await sendCode(f.email)
        setOtpTries(0)
        setMode('code-verify')
        setCooldown(60)
      })
    }
    if (mode === 'code-verify') {
      if (otpTries >= MAX_OTP_ATTEMPTS)
        return setError('Too many code attempts — please request a new code.')
      if (!/^\d{6,8}$/.test(f.code)) return setError('Enter the code from the email.')
      setOtpTries((n) => n + 1)
      return attempt(async () => {
        try {
          done(await verifyCode(f.email, f.code))
        } catch (e) {
          // wrong/expired: stay on this screen with a fresh-code escape hatch, no page reload
          throw e
        }
      })
    }
  }

  const strength = (() => {
    const p = f.password
    let n = 0
    if (p.length >= 8) n++
    if (p.length >= 12) n++
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) n++
    if (/\d/.test(p)) n++
    if (p && !/^[A-Za-z0-9]/.test(p)) n++
    return n
  })()

  const heading: Record<Mode, string> = {
    signin: title,
    signup: 'Create your account',
    forgot: 'Reset your password',
    code: 'Sign in with a code',
    'code-verify': 'Check your email',
    sent: 'Check your email',
  }

  const fieldLabel = 'sr-block'

  return (
    <div className="auth-card">
      <div className="auth-head">
        <img src="/images/brand/aruna-logo-clear.png" alt="Aruna Textile" className="auth-logo" />
        <h2 className="auth-title">{heading[mode]}</h2>

        {(mode === 'signin' || mode === 'signup') && (
          <div className="auth-tabs" role="tablist" aria-label="Sign in or create account">
            {([['signin', 'Sign in'], ['signup', 'Create account']] as const).map(([m, l]) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => go(m)} className={mode === m ? 'on' : ''}>
                {l}
              </button>
            ))}
          </div>
        )}
        {mode === 'signin' && <p className="auth-intro">{intro}</p>}
        {mode === 'signin' && notice && <p role="status" className="auth-sent" style={{ marginTop: 12 }}>{notice}</p>}
        {mode === 'signup' && notice && <p role="status" className="auth-sent" style={{ marginTop: 12 }}>{notice}</p>}
        {mode === 'forgot' && <p className="auth-intro">Enter your email and we’ll send a link to choose a new password.</p>}
        {mode === 'code' && <p className="auth-intro">We’ll email you a 6-digit code — no password needed.</p>}
        {mode === 'code-verify' && <p className="auth-intro">We sent a code to <strong>{f.email}</strong>. Enter it below, or open the link in the email.</p>}
        {mode === 'sent' && <p role="status" className="auth-sent">{notice}</p>}
      </div>

      {mode !== 'sent' && (
        <form onSubmit={submit} noValidate className="auth-form">
          {mode === 'signup' && (
            <label className="auth-field"><span className={fieldLabel}>Full name</span>
              <input autoComplete="name" value={f.name} onChange={set('name')} placeholder="Your name" /></label>
          )}
          {mode !== 'code-verify' && (
            <label className="auth-field"><span className={fieldLabel}>Email</span>
              <input type="email" autoComplete="email" autoFocus value={f.email} onChange={set('email')} placeholder="you@example.com" /></label>
          )}
          {(mode === 'signin' || mode === 'signup') && (
            <label className="auth-field">
              <span className={fieldLabel}>Password</span>
              <span className="auth-pw">
                <input type={show ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={f.password} onChange={set('password')} />
                <button type="button" onClick={() => setShow((s) => !s)} className="auth-pw-toggle" aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
              </span>
              {mode === 'signup' && f.password && (
                <span className="auth-strength" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((i) => <span key={i} className={i < strength ? (strength >= 4 ? 'good' : strength >= 3 ? 'ok' : 'low') : ''} />)}
                </span>
              )}
            </label>
          )}
          {mode === 'signup' && (
            <label className="auth-field"><span className={fieldLabel}>Confirm password</span>
              <input type={show ? 'text' : 'password'} autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></label>
          )}
          {mode === 'code-verify' && (
            <div className="auth-field">
              <span className={fieldLabel}>6-digit code</span>
              <OtpInput
                value={f.code}
                onChange={(v) => setF((x) => ({ ...x, code: v }))}
                disabled={busy || otpTries >= MAX_OTP_ATTEMPTS}
              />
              {otpTries >= MAX_OTP_ATTEMPTS && (
                <p role="alert" className="auth-error">Too many attempts — request a new code and try again.</p>
              )}
            </div>
          )}

          {error && <p role="alert" className="auth-error">{error}</p>}

          {/* wrong password OR no account yet - Supabase never says which (privacy), so offer the next steps */}
          {mode === 'signin' && error.startsWith('We couldn’t sign you in') && (
            <div className="auth-help">
              <p>Check the email and password, or choose what fits:</p>
              <div className="auth-help-actions">
                <button type="button" onClick={() => { go('signup'); setF((x) => ({ ...x, confirm: '' })) }}>New here? Create an account</button>
                <button type="button" onClick={() => go('forgot')}>Reset my password</button>
              </div>
              <button type="button" onClick={() => go('code')}>Or sign in with a one-time code by email</button>
            </div>
          )}

          {error.startsWith('Please confirm your email') && (
            <button type="button" disabled={busy || cooldown > 0}
              onClick={() => attempt(async () => { await resendConfirmation(f.email); setNotice('Confirmation email sent again.'); setCooldown(60) })} className="auth-link">
              {cooldown ? `Send again in ${cooldown}s` : 'Send the confirmation email again'}
            </button>
          )}

          <button type="submit" disabled={busy || (mode === 'code-verify' && otpTries >= MAX_OTP_ATTEMPTS)} className="auth-submit">
            {busy ? <><span className="auth-spinner" aria-hidden="true" /> Please wait…</> :
              <span>{({ signin: 'Sign in', signup: 'Create account', forgot: 'Email me a reset link', code: 'Email me a code', 'code-verify': 'Verify code', sent: 'Continue' } as Record<Mode, string>)[mode]} <Arrow /></span>}
          </button>

          <div className="auth-switch">
            {mode === 'signin' && <button type="button" className="auth-link" onClick={() => go('forgot')}>Forgot password?</button>}
            {(mode === 'signin' || mode === 'signup') && <button type="button" className="auth-link" onClick={() => go('code')}>Email me a sign-in code instead</button>}
            {['forgot', 'code'].includes(mode) && <button type="button" className="auth-link" onClick={() => go('signin')}>Back to sign in</button>}
            {mode === 'code-verify' && (
              <>
                <button type="button" className="auth-link" onClick={() => go('code')}>Use a different email</button>
                {/* Resend (spec): a new code supersedes the old one and the attempt counter resets */}
                <button type="button" disabled={cooldown > 0 || busy}
                  onClick={() => attempt(async () => {
                    await sendCode(f.email)
                    setF((x) => ({ ...x, code: '' }))
                    setOtpTries(0)
                    setError('')
                    setCooldown(60)
                  })} className="auth-link">
                  {cooldown ? `Resend code in ${cooldown}s` : 'Didn’t receive the code? Resend'}
                </button>
              </>
            )}
          </div>
        </form>
      )}
      {mode === 'sent' && (
        <button type="button" onClick={() => go('signin')} className="auth-submit ghost">Back to sign in</button>
      )}
      <p className="auth-foot">Your account keeps your bag on every device, remembers your delivery details and lets you follow and pay for your orders.</p>
    </div>
  )
}
