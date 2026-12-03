import { forwardRef, useEffect, useRef, useState, type FormEvent } from 'react'
import { adminSignOut, forgotPassword, passwordProblem, resendCode, resetPassword, signInWithPassword, verifyCode } from './api'
import { Button } from './ui'

// Admin sign-in (same flow as the Kridhya reference):
//   1. email + password  → if correct, a 6-digit code is emailed (Brevo)
//   2. enter the code    → this sign-in session is verified → dashboard
// Forgot password:
//   a. email               → a 6-digit reset code is emailed (only if it's an admin email)
//   b. code + new password → password changed → back to step 1 (password + code again)
type Step = 'password' | 'code' | 'forgot' | 'reset'

const LOCK_KEY = 'aruna-admin-lock'
const MAX_TRIES = 5

// light client-side brake on repeated wrong passwords (Supabase + the server rate-limit too)
function lockedMs() {
  try {
    const l = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null')
    return l?.until > Date.now() ? l.until - Date.now() : 0
  } catch {
    return 0
  }
}
function noteFailure() {
  try {
    const l = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null') || { tries: 0 }
    const tries = (l.until && l.until < Date.now() ? 0 : l.tries || 0) + 1
    localStorage.setItem(LOCK_KEY, JSON.stringify(tries >= MAX_TRIES ? { tries: 0, until: Date.now() + 60_000 } : { tries }))
  } catch { /* storage blocked */ }
}

const TITLES: Record<Step, { title: string; lead: string }> = {
  password: { title: 'Sign in', lead: 'Manage orders, shipping, products and custom requests.' },
  code: { title: 'Check your email', lead: '' },
  forgot: { title: 'Forgot password', lead: 'Enter your admin email and we’ll send you a 6-digit reset code.' },
  reset: { title: 'Choose a new password', lead: '' },
}

export default function Login({ pendingCode, onVerified }: { pendingCode?: boolean; onVerified: () => void }) {
  const [step, setStep] = useState<Step>(pendingCode ? 'code' : 'password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [show, setShow] = useState(false)
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [cool, setCool] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!cool) return
    const t = setTimeout(() => setCool((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cool])
  useEffect(() => { if (step === 'code' || step === 'reset') codeRef.current?.focus() }, [step])

  const go = (s: Step, keepInfo = false) => {
    setStep(s)
    setErr('')
    if (!keepInfo) setInfo('')
    setCode('')
    setPassword('')
    setPassword2('')
    setShow(false)
  }
  const attempt = async (fn: () => Promise<void>) => {
    setErr('')
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // 1 · password → emailed code
  const submitPassword = (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return setErr('Enter your email and password.')
    const wait = lockedMs()
    if (wait) return setErr(`Too many attempts. Try again in ${Math.ceil(wait / 1000)} seconds.`)
    attempt(async () => {
      try {
        const r = await signInWithPassword(email, password)
        localStorage.removeItem(LOCK_KEY)
        setSentTo(r.to)
        go('code')
        setCool(45)
      } catch (e) {
        noteFailure()
        setPassword('')
        throw e
      }
    })
  }

  // 2 · code → dashboard
  const submitCode = (e?: FormEvent) => {
    e?.preventDefault()
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from the email.')
    attempt(async () => {
      try {
        await verifyCode(code)
        onVerified()
      } catch (e) {
        setCode('')
        if (/sign in again/i.test((e as Error).message)) {
          await adminSignOut()
          go('password')
        }
        throw e
      }
    })
  }
  const resend = () =>
    attempt(async () => {
      const r = await resendCode()
      setSentTo(r.to)
      setInfo(`A new code was sent to ${r.to}.`)
      setCool(45)
    })

  // a · forgot → emailed reset code
  const submitForgot = (e?: FormEvent) => {
    e?.preventDefault()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErr('Enter your admin email address.')
    attempt(async () => {
      const r = await forgotPassword(email)
      go('reset')
      setInfo(r.message)
      setCool(45)
    })
  }

  // b · code + new password → back to sign in
  const submitReset = (e: FormEvent) => {
    e.preventDefault()
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from the email.')
    const problem = passwordProblem(password)
    if (problem) return setErr(problem)
    if (password !== password2) return setErr('The two passwords don’t match.')
    attempt(async () => {
      const r = await resetPassword(email, code, password)
      await adminSignOut()
      go('password', true)
      setInfo(r.message)
    })
  }

  const t = TITLES[step]

  return (
    <div className="a-login">
      <a href="/" className="a-login__back">← Back to website</a>
      <div className="a-login__card">
        <img src="/images/brand/aruna-logo-clear.png" alt="Aruna Textile" className="a-login__logo" />
        <p className="a-kicker">Admin dashboard</p>
        <h1>{t.title}</h1>
        {t.lead && <p className="a-login__note a-login__lead a-login__intro">{t.lead}</p>}

        {step === 'password' && (
          <form onSubmit={submitPassword} className="a-login__form" noValidate>
            <label className="a-field a-field--full">
              <span className="a-field__lbl">Email</span>
              <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <div className="a-field a-field--full">
              <span className="a-field__lbl a-field__lbl--row"><label htmlFor="a-pw">Password</label><button type="button" className="a-link" onClick={() => go('forgot')}>Forgot password?</button></span>
              <PasswordInput id="a-pw" value={password} onChange={setPassword} show={show} onToggle={() => setShow((s) => !s)} autoComplete="current-password" />
            </div>
            {info && !err && <p className="a-ok" role="status">{info}</p>}
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} className="a-btn--block">{busy ? 'Checking…' : 'Continue'}</Button>
            <p className="a-login__note a-login__lead">After your password we email a one-time code to finish signing in.</p>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode} className="a-login__form" noValidate>
            <p className="a-notice">Password accepted. For security we’ve emailed a 6-digit code{sentTo ? <> to <b>{sentTo}</b></> : ''}. It expires in 10 minutes — check spam too.</p>
            <CodeInput ref={codeRef} value={code} onChange={setCode} label="Sign-in code" />
            {info && !err && <p className="a-ok" role="status">{info}</p>}
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} disabled={code.length !== 6} className="a-btn--block">{busy ? 'Verifying…' : 'Verify & sign in'}</Button>
            <div className="a-login__row">
              <button type="button" className="a-link" disabled={cool > 0 || busy} onClick={resend}>{cool > 0 ? `New code in ${cool}s` : 'Send a new code'}</button>
              <button type="button" className="a-link" onClick={async () => { await adminSignOut(); go('password') }}>Use another account</button>
            </div>
          </form>
        )}

        {step === 'forgot' && (
          <form onSubmit={submitForgot} className="a-login__form" noValidate>
            <label className="a-field a-field--full">
              <span className="a-field__lbl">Admin email</span>
              <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} className="a-btn--block">{busy ? 'Sending…' : 'Email me a reset code'}</Button>
            <div className="a-login__row a-login__row--center"><button type="button" className="a-link" onClick={() => go('password')}>← Back to sign in</button></div>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={submitReset} className="a-login__form" noValidate>
            {info && <p className="a-notice">{info}</p>}
            <CodeInput ref={codeRef} value={code} onChange={setCode} label="Reset code" />
            <div className="a-field a-field--full">
              <label className="a-field__lbl" htmlFor="a-pw1">New password</label>
              <PasswordInput id="a-pw1" value={password} onChange={setPassword} show={show} onToggle={() => setShow((s) => !s)} autoComplete="new-password" />
              <span className="a-hint" style={{ marginTop: 0 }}>At least 10 characters, with letters and numbers.</span>
            </div>
            <div className="a-field a-field--full">
              <label className="a-field__lbl" htmlFor="a-pw2">Confirm new password</label>
              <PasswordInput id="a-pw2" value={password2} onChange={setPassword2} show={show} onToggle={() => setShow((s) => !s)} autoComplete="new-password" />
            </div>
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} className="a-btn--block">{busy ? 'Saving…' : 'Change password'}</Button>
            <div className="a-login__row">
              <button type="button" className="a-link" disabled={cool > 0 || busy} onClick={() => submitForgot()}>{cool > 0 ? `New code in ${cool}s` : 'Send a new code'}</button>
              <button type="button" className="a-link" onClick={() => go('password')}>Back to sign in</button>
            </div>
          </form>
        )}
      </div>
      <p className="a-login__foot">Aruna Textiles · Admin portal</p>
    </div>
  )
}

const CodeInput = forwardRef<HTMLInputElement, { value: string; onChange: (v: string) => void; label: string }>(function CodeInput({ value, onChange, label }, ref) {
  return (
    <label className="a-field a-field--full">
      <span className="a-field__lbl">{label}</span>
      <input
        ref={ref}
        className="a-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        placeholder="••••••"
      />
    </label>
  )
})

function PasswordInput({ id, value, onChange, show, onToggle, autoComplete }: { id: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void; autoComplete: string }) {
  return (
    <span className="a-pw">
      <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="a-pw__toggle" onClick={onToggle} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        )}
      </button>
    </span>
  )
}
