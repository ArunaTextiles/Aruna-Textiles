import { useEffect, useRef, useState, type FormEvent } from 'react'
import { adminSignOut, resendCode, signInWithPassword, verifyCode } from './api'
import { Button } from './ui'

const LOCK_KEY = 'aruna-admin-lock'
const MAX_TRIES = 5

// light client-side brake on repeated wrong passwords (the server and Supabase rate-limit too)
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

export default function Login({ pendingCode, onVerified }: { pendingCode?: boolean; onVerified: () => void }) {
  const [step, setStep] = useState<'password' | 'code'>(pendingCode ? 'code' : 'password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [cool, setCool] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!cool) return
    const t = setTimeout(() => setCool((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cool])
  useEffect(() => { if (step === 'code') codeRef.current?.focus() }, [step])

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    const wait = lockedMs()
    if (wait) return setErr(`Too many attempts. Try again in ${Math.ceil(wait / 1000)} seconds.`)
    setBusy(true)
    try {
      const r = await signInWithPassword(email, password)
      setSentTo(r.to)
      setPassword('')
      setStep('code')
      setCool(45)
      localStorage.removeItem(LOCK_KEY)
    } catch (e) {
      noteFailure()
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const submitCode = async (e?: FormEvent) => {
    e?.preventDefault()
    if (code.length !== 6) return setErr('Enter the 6-digit code from the email.')
    setErr('')
    setBusy(true)
    try {
      await verifyCode(code)
      onVerified()
    } catch (e) {
      const m = (e as Error).message
      setErr(m)
      setCode('')
      if (/sign in again/i.test(m)) {
        await adminSignOut()
        setStep('password')
      }
    } finally {
      setBusy(false)
    }
  }

  const resend = async () => {
    setErr('')
    try {
      const r = await resendCode()
      setSentTo(r.to)
      setCool(45)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <div className="a-login">
      <div className="a-login__card">
        <img src="/images/brand/aruna-logo-clear.png" alt="Aruna Textile" className="a-login__logo" />
        <p className="a-kicker">Admin dashboard</p>

        {step === 'password' ? (
          <form onSubmit={submitPassword} className="a-login__form">
            <h1>Sign in</h1>
            <label className="a-field a-field--full">
              <span className="a-field__lbl">Email</span>
              <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="a-field a-field--full">
              <span className="a-field__lbl">Password</span>
              <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} className="a-btn--block">Continue</Button>
            <p className="a-login__note a-login__lead">After your password we email a one-time code to finish signing in.</p>
          </form>
        ) : (
          <form onSubmit={submitCode} className="a-login__form">
            <h1>Check your email</h1>
            <p className="a-login__note a-login__lead" style={{ marginTop: 0 }}>{sentTo ? <>We sent a 6-digit code to <b>{sentTo}</b>.</> : 'Enter the 6-digit code we emailed you.'} It expires in 10 minutes.</p>
            <input
              ref={codeRef}
              className="a-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="6-digit code"
              maxLength={6}
              value={code}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 6)
                setCode(v)
              }}
              placeholder="••••••"
            />
            {err && <p className="a-err" role="alert">{err}</p>}
            <Button type="submit" busy={busy} disabled={code.length !== 6} className="a-btn--block">Verify &amp; sign in</Button>
            <div className="a-login__row">
              <button type="button" className="a-link" disabled={cool > 0} onClick={resend}>{cool > 0 ? `Resend code in ${cool}s` : 'Resend code'}</button>
              <button type="button" className="a-link" onClick={async () => { await adminSignOut(); setStep('password'); setCode(''); setErr('') }}>Use another account</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
