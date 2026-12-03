import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'quiet' | 'danger'; size?: 'sm' | 'md'; busy?: boolean }
export function Button({ variant = 'primary', size = 'md', busy, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button {...rest} disabled={disabled || busy} className={cx('a-btn', `a-btn--${variant}`, size === 'sm' && 'a-btn--sm', className)}>
      {busy && <span className="a-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

export function Section({ title, aside, hint, children, className }: { title: string; aside?: ReactNode; hint?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx('a-card', className)}>
      <header className="a-card__head">
        <div><h2>{title}</h2>{hint && <p className="a-hint">{hint}</p>}</div>
        {aside}
      </header>
      <div className="a-card__body">{children}</div>
    </section>
  )
}

export function Field({ label, hint, children, full }: { label: string; hint?: string; children: ReactNode; full?: boolean }) {
  return (
    <label className={cx('a-field', full && 'a-field--full')}>
      <span className="a-field__lbl">{label}{hint && <em>{hint}</em>}</span>
      {children}
    </label>
  )
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'gold'
export const Pill = ({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) => <span className={`a-pill a-pill--${tone}`}>{children}</span>

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'warn' },
  placed: { label: 'New', tone: 'info' },
  confirmed: { label: 'Confirmed', tone: 'info' },
  packed: { label: 'Packed', tone: 'gold' },
  shipped: { label: 'Shipped', tone: 'gold' },
  out_for_delivery: { label: 'Out for delivery', tone: 'gold' },
  delivered: { label: 'Delivered', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  returned: { label: 'Returned', tone: 'bad' },
}
export const PAYMENT: Record<string, { label: string; tone: Tone }> = {
  paid: { label: 'Paid', tone: 'ok' },
  cod: { label: 'COD', tone: 'info' },
  pending: { label: 'Unpaid', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
  refunded: { label: 'Refunded', tone: 'muted' },
  partially_refunded: { label: 'Part refunded', tone: 'warn' },
}
export const StatusPill = ({ status }: { status: string }) => <Pill tone={STATUS[status]?.tone}>{STATUS[status]?.label || status}</Pill>
export function PaymentPill({ status, method }: { status: string; method?: string }) {
  const s = method === 'cod' && status === 'pending' ? PAYMENT.cod : PAYMENT[status] || { label: status, tone: 'muted' as Tone }
  return <Pill tone={s.tone}>{s.label}</Pill>
}

export function Toast({ message, error, onDone }: { message: string; error?: boolean; onDone: () => void }) {
  useEffect(() => {
    if (!message) return
    const t = setTimeout(onDone, error ? 6000 : 3200)
    return () => clearTimeout(t)
  }, [message, error, onDone])
  if (!message) return null
  return <div role="status" className={cx('a-toast', error && 'a-toast--err')}>{message}</div>
}

export function Confirm({ open, title, body, confirmLabel, danger, busy, onConfirm, onClose, children }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean
  onConfirm: () => void; onClose: () => void; children?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="a-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="a-modal__box">
        <h3>{title}</h3>
        {body && <div className="a-modal__body">{body}</div>}
        {children}
        <div className="a-modal__foot">
          <Button variant="quiet" onClick={onClose}>Back</Button>
          <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="a-empty">{children}</div>

export const Icon = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
export const I = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  bag: 'M6 7h12l1 14H5L6 7zM9 7a3 3 0 0 1 6 0',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  mail: 'M4 5h16v14H4zM4 6l8 7 8-7',
  out: 'M15 4h4v16h-4M10 16l4-4-4-4M14 12H4',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  back: 'M15 18l-6-6 6-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  truck: 'M1 4h14v12H1zM15 9h4l3 3v4h-7',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z',
  phone: 'M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2',
  chat: 'M21 12a8 8 0 0 1-11.7 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5L20 7',
}

// Aruna brand block — same as the email header: real logo (brand colours untouched, so it always
// sits on a light surface), a brass ◆ ornament and the tagline.
//   size 'lg' → sign-in card · 'md' → sidebar panel · 'sm' → phone top bar (logo + tagline only)
export function BrandMark({ size = 'md', label }: { size?: 'sm' | 'md' | 'lg'; label?: string }) {
  return (
    <div className={`a-brand a-brand--${size}`}>
      <img src="/images/brand/aruna-logo-clear.png" alt="Aruna Textiles" className="a-brand__logo" />
      {size !== 'sm' && (
        <span className="a-brand__orn" aria-hidden="true"><i /><b>◆</b><i /></span>
      )}
      {/* breaks only at the dot: one line when there's room, two tidy lines when not */}
      <span className="a-brand__tag"><span>Handwoven rugs &amp; carpets</span><span className="a-brand__sep"> · </span><span>Panipat, India</span></span>
      {label && <span className="a-brand__label">{label}</span>}
    </div>
  )
}
