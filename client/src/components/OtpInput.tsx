import { useEffect, useRef } from 'react'

// Six single-character boxes for the email code (spec: automatic focus progression,
// paste support, backspace navigation). The parent's `value` string is the single
// source of truth; this component only shapes the keystrokes.
export default function OtpInput({ value, onChange, disabled }: {
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const LEN = 6
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const box = (i: number) => refs.current[i]

  const setAt = (i: number, ch: string) => {
    const next = Array.from({ length: LEN }, (_, j) => (j === i ? ch : value[j] || ''))
    onChange(next.join(''))
    if (ch && i < LEN - 1) box(i + 1)?.focus()
  }

  const onKey = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault()
      if (value[i]) setAt(i, '')
      else if (i > 0) { setAt(i - 1, ''); box(i - 1)?.focus() }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault(); box(i - 1)?.focus()
    } else if (e.key === 'ArrowRight' && i < LEN - 1) {
      e.preventDefault(); box(i + 1)?.focus()
    }
  }

  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, LEN)
    if (!text) return
    e.preventDefault()
    onChange(text)
    box(Math.min(text.length, LEN - 1))?.focus()
  }

  // land on the first box whenever this screen appears
  useEffect(() => { refs.current[0]?.focus() }, [])

  return (
    <div className="auth-otp" onPaste={onPaste}>
      {Array.from({ length: LEN }, (_, i) => (
        <input key={i}
          ref={(el) => { refs.current[i] = el }}
          className="auth-otp-box"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          value={value[i] || ''}
          disabled={disabled}
          aria-label={`Digit ${i + 1} of ${LEN}`}
          onChange={(e) => setAt(i, e.target.value.replace(/\D/g, '').slice(-1))}
          onKeyDown={(e) => onKey(i, e)}
        />
      ))}
    </div>
  )
}
