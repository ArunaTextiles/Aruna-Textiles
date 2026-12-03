import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useOrders } from '../AdminApp'
import { admin, inr, when, type AdminOrder, type OrderInfo } from '../api'
import { openInvoice } from '../../lib/invoice'
import { ORDER_STAGES } from '../../lib/orders'
import type { Order } from '../../lib/types'
import { Button, Confirm, Field, Icon, I, PaymentPill, Pill, Section, StatusPill, STATUS, Toast, cx } from '../ui'

const NEXT: Record<string, { to: string; label: string }> = {
  placed: { to: 'confirmed', label: 'Confirm order' },
  confirmed: { to: 'packed', label: 'Mark as packed' },
  packed: { to: 'shipped', label: 'Mark as shipped' },
  shipped: { to: 'out_for_delivery', label: 'Mark out for delivery' },
  out_for_delivery: { to: 'delivered', label: 'Mark as delivered' },
}
const OPEN = ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery']

const toOrder = (o: AdminOrder): Order => ({
  id: o.id, orderNo: o.order_no, status: o.status as Order['status'], paymentStatus: o.payment_status as Order['paymentStatus'],
  paymentMethod: (o.payment_method === 'cod' ? 'cod' : 'online'), customer: o.customer, address: o.address, items: o.items,
  subtotal: o.subtotal, shipping: o.shipping, discount: o.discount, coupon: o.coupon, total: o.total, refundedAmount: o.refunded_amount,
  courier: o.courier, trackingNo: o.tracking_no || o.awb, trackingUrl: o.tracking_url, createdAt: o.created_at,
})

export default function OrderView() {
  const { id = '' } = useParams()
  const { reload } = useOrders()
  const [info, setInfo] = useState<OrderInfo | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState<{ msg: string; err?: boolean }>({ msg: '' })
  const [note, setNote] = useState('')
  const [ship, setShip] = useState({ courier: '', trackingNo: '', trackingUrl: '' })
  const [confirm, setConfirm] = useState<'' | 'cancel' | 'returned'>('')
  const [adminNote, setAdminNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await admin.info(id)
      setInfo(r)
      setLoadErr('')
      setAdminNote((v) => (v === null ? r.order.admin_note || '' : v))
      setShip((s) => ({ courier: s.courier || r.order.courier || '', trackingNo: s.trackingNo || r.order.tracking_no || '', trackingUrl: s.trackingUrl || r.order.tracking_url || '' }))
    } catch (e) {
      setLoadErr((e as Error).message)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  // run a server action → toast its message → refresh the order + the list
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T & { message?: string }>, ok: string) => {
    setBusy(key)
    try {
      const r = await fn()
      await Promise.all([load(), reload()])
      setToast({ msg: r?.message || ok })
      return r
    } catch (e) {
      setToast({ msg: (e as Error).message, err: true })
      return null
    } finally {
      setBusy('')
    }
  }, [load, reload])

  if (loadErr) return <p className="a-center">{loadErr} <Link to="/admin/orders">Back to orders</Link></p>
  if (!info) return <p className="a-center">Loading order…</p>

  const o = info.order
  const next = NEXT[o.status]
  const cur = ORDER_STAGES.findIndex((s) => s.id === o.status)
  const phone = (o.customer?.phone || '').replace(/\D/g, '').slice(-10)
  const paidOnline = ['paid', 'partially_refunded', 'refunded'].includes(o.payment_status) && !!o.razorpay_payment_id

  const move = (status: string, label: string) =>
    run(`status:${status}`, async () => {
      const r = await admin.action(o.id, 'status', { status, note, courier: ship.courier.trim(), trackingNo: ship.trackingNo.trim(), trackingUrl: ship.trackingUrl.trim() })
      setNote('')
      return r
    }, label)

  return (
    <>
      <Link to="/admin/orders" className="a-back"><Icon d={I.back} size={15} /> Orders</Link>
      <div className="a-pagehead">
        <div>
          <h1 className="num">{o.order_no}</h1>
          <p className="a-sub">Placed {when(o.created_at)} · {o.payment_method === 'cod' ? 'Cash on Delivery' : 'Online payment'}</p>
        </div>
        <div className="a-pagehead__actions">
          <StatusPill status={o.status} />
          <PaymentPill status={o.payment_status} method={o.payment_method} />
          <Button variant="ghost" size="sm" onClick={() => openInvoice(toOrder(o))}><Icon d={I.print} size={14} /> Invoice</Button>
        </div>
      </div>

      <div className="a-detail">
        <div className="a-detail__main">
          {/* ── progress / next step ── */}
          <Section title="Fulfilment">
            {OPEN.includes(o.status) || o.status === 'delivered' ? (
              <ol className="a-steps">
                {ORDER_STAGES.map((s, i) => (
                  <li key={s.id} className={cx(i < cur && 'done', i === cur && 'now')}>
                    <span>{i <= cur ? <Icon d={I.check} size={12} /> : i + 1}</span>{s.label}
                  </li>
                ))}
              </ol>
            ) : null}

            {next ? (
              <div className="a-stack">
                {next.to === 'shipped' && !o.awb && (
                  <div className="a-form3">
                    <Field label="Courier" hint="required"><input value={ship.courier} onChange={(e) => setShip({ ...ship, courier: e.target.value })} placeholder="Delhivery, Blue Dart…" /></Field>
                    <Field label="Tracking / AWB no."><input value={ship.trackingNo} onChange={(e) => setShip({ ...ship, trackingNo: e.target.value })} /></Field>
                    <Field label="Tracking link"><input value={ship.trackingUrl} onChange={(e) => setShip({ ...ship, trackingUrl: e.target.value })} placeholder="https://…" /></Field>
                  </div>
                )}
                <Field label="Note for the timeline" hint="optional"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Quality checked, gift-wrapped" /></Field>
                <div className="a-row">
                  <Button busy={busy === `status:${next.to}`} disabled={!!busy || (next.to === 'shipped' && !o.awb && !ship.courier.trim())} onClick={() => move(next.to, `Moved to “${STATUS[next.to]?.label}”`)}>{next.label} →</Button>
                  {['placed', 'confirmed', 'packed'].includes(o.status) && <Button variant="quiet" className="a-danger-text" onClick={() => setConfirm('cancel')}>Cancel order</Button>}
                  {['shipped', 'out_for_delivery'].includes(o.status) && <Button variant="quiet" onClick={() => setConfirm('returned')}>Mark returned (RTO)</Button>}
                </div>
                <p className="a-hint">{info.emails ? 'The customer is emailed when the order ships, is out for delivery, is delivered or cancelled.' : 'Customer emails are off (Brevo not set up).'}</p>
              </div>
            ) : (
              <p className="a-muted">
                {o.status === 'delivered' ? 'Delivered — nothing left to do.'
                  : o.status === 'awaiting_payment' ? 'Waiting for the customer to pay online. Unpaid orders are cancelled automatically after 30 minutes and their stock is released. If the customer says they paid, use “Check with Razorpay” below.'
                    : o.status === 'returned' ? 'This parcel was returned to the studio.'
                      : 'This order was cancelled and its items went back to stock.'}
              </p>
            )}
            {o.status === 'awaiting_payment' && (
              <div className="a-row" style={{ marginTop: 12 }}>
                <Button variant="quiet" className="a-danger-text" onClick={() => setConfirm('cancel')}>Cancel order</Button>
              </div>
            )}
          </Section>

          <ShippingPanel o={o} info={info} busy={busy} run={run} />
          <PaymentPanel o={o} info={info} busy={busy} run={run} paidOnline={paidOnline} />

          <Section title={`Items (${o.items.length})`}>
            <ul className="a-items">
              {o.items.map((it, i) => (
                <li key={i}>
                  {it.image ? <img src={it.image} alt="" /> : <span className="a-items__ph" />}
                  <div className="a-items__main"><b>{it.name}</b><span>{[it.technique, it.size].filter(Boolean).join(' · ')}</span></div>
                  <span className="num a-muted">{it.qty} × {inr(it.price)}</span>
                  <span className="num a-strong">{inr(it.qty * it.price)}</span>
                </li>
              ))}
            </ul>
            <dl className="a-totals">
              <div><dt>Subtotal</dt><dd className="num">{inr(o.subtotal)}</dd></div>
              {!!o.discount && <div><dt>Discount{o.coupon ? ` (${o.coupon})` : ''}</dt><dd className="num">− {inr(o.discount)}</dd></div>}
              <div><dt>Shipping</dt><dd className="num">{o.shipping ? inr(o.shipping) : 'Free'}</dd></div>
              <div className="grand"><dt>Total</dt><dd className="num">{inr(o.total)}</dd></div>
              {!!o.refunded_amount && <div className="a-danger-text"><dt>Refunded</dt><dd className="num">− {inr(o.refunded_amount)}</dd></div>}
            </dl>
          </Section>

          <Section title="Timeline" hint="Everything that happened to this order">
            <ol className="a-timeline">
              {info.events.map((e) => (
                <li key={e.id}>
                  <span className="a-timeline__dot" />
                  <div><b>{STATUS[e.status]?.label || e.status}</b>{e.note && <span> — {e.note}</span>}<time>{when(e.created_at)}</time></div>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <aside className="a-detail__side">
          <Section title="Customer">
            <p className="a-strong">{o.customer?.name}</p>
            <p className="a-small"><a href={`mailto:${o.customer?.email}`}>{o.customer?.email}</a></p>
            <p className="a-small num">{o.customer?.phone}</p>
            {phone && (
              <div className="a-row" style={{ marginTop: 10 }}>
                <a className="a-btn a-btn--ghost a-btn--sm" href={`tel:+91${phone}`}><Icon d={I.phone} size={13} /> Call</a>
                <a className="a-btn a-btn--ghost a-btn--sm" target="_blank" rel="noreferrer" href={`https://wa.me/91${phone}?text=${encodeURIComponent(`Hello ${o.customer?.name?.split(' ')[0] || ''}, this is Aruna Textile about your order ${o.order_no}.`)}`}><Icon d={I.chat} size={13} /> WhatsApp</a>
              </div>
            )}
            <h3 className="a-subhead">Deliver to</h3>
            <p className="a-small">{o.address?.line1}{o.address?.line2 && <><br />{o.address.line2}</>}<br />{o.address?.city}, {o.address?.state} <span className="num">{o.address?.pin}</span></p>
            {o.note && (<><h3 className="a-subhead">Customer note</h3><p className="a-small">{o.note}</p></>)}
          </Section>

          <EmailPanel o={o} on={info.emails} busy={busy} run={run} />

          <Section title="Internal note" hint="Only the team sees this">
            <textarea rows={3} className="a-textarea" value={adminNote ?? ''} onChange={(e) => setAdminNote(e.target.value)} />
            <Button size="sm" variant="ghost" busy={busy === 'note'} style={{ marginTop: 8 }} onClick={() => run('note', () => admin.action(o.id, 'note', { note: adminNote }), 'Note saved')}>Save note</Button>
          </Section>
        </aside>
      </div>

      <Confirm
        open={confirm === 'cancel'}
        title={`Cancel ${o.order_no}?`}
        danger
        busy={busy === 'status:cancelled'}
        confirmLabel="Cancel order"
        body={<p>The items go back to stock{o.shiprocket_order_id ? ', the Shiprocket shipment is cancelled' : ''} and the customer is emailed.{paidOnline ? ' It was paid online — refund it afterwards from the Payment section.' : ''}</p>}
        onConfirm={async () => { await move('cancelled', 'Order cancelled'); setConfirm('') }}
        onClose={() => setConfirm('')}
      />
      <Confirm
        open={confirm === 'returned'}
        title={`Mark ${o.order_no} as returned?`}
        busy={busy === 'status:returned'}
        confirmLabel="Mark returned"
        body={<p>Use this when the courier brings the parcel back (RTO). Refund separately if the customer paid online.</p>}
        onConfirm={async () => { await move('returned', 'Marked as returned'); setConfirm('') }}
        onClose={() => setConfirm('')}
      />
      <Toast message={toast.msg} error={toast.err} onDone={() => setToast({ msg: '' })} />
    </>
  )
}

type Run = <T>(key: string, fn: () => Promise<T & { message?: string }>, ok: string) => Promise<(T & { message?: string }) | null>

/* ─────────── Shipping (Shiprocket) ─────────── */
function ShippingPanel({ o, info, busy, run }: { o: AdminOrder; info: OrderInfo; busy: string; run: Run }) {
  const [couriers, setCouriers] = useState<{ id: number; name: string; rate: number; etd?: string; days?: number; recommended?: boolean }[] | null>(null)
  const [pick, setPick] = useState('')
  const closed = ['awaiting_payment', 'cancelled', 'returned'].includes(o.status)
  const act = (action: string, extra: Record<string, unknown>, msg: string) => run(`ship:${action}`, () => admin.action(o.id, action, extra), msg)
  const b = (k: string) => busy === `ship:${k}`

  return (
    <Section title="Shipping" aside={<Pill tone={info.shiprocket ? 'ok' : 'muted'}>{info.shiprocket ? 'Shiprocket on' : 'Manual'}</Pill>}>
      <dl className="a-kv">
        <div><dt>Courier</dt><dd>{o.courier || '—'}</dd></div>
        <div><dt>AWB / tracking</dt><dd className="num">{o.awb || o.tracking_no || '—'}</dd></div>
        {info.shiprocket && <div><dt>Shiprocket order</dt><dd className="num">{o.shiprocket_order_id || '—'}</dd></div>}
        {o.tracking_url && <div><dt>Tracking link</dt><dd><a href={o.tracking_url} target="_blank" rel="noreferrer" className="a-link">Open <Icon d={I.ext} size={12} /></a></dd></div>}
      </dl>

      {closed ? (
        <p className="a-hint">Shipping actions are available once the order is paid (or COD) and not cancelled.</p>
      ) : !info.shiprocket ? (
        <p className="a-hint">Shiprocket isn’t connected — ship with any courier, then enter the courier and tracking number when you mark the order shipped. Set SHIPROCKET_EMAIL / PASSWORD / PICKUP_PINCODE in Vercel to automate this.</p>
      ) : (
        <div className="a-stack" style={{ marginTop: 14 }}>
          <div className="a-row">
            {!o.shiprocket_order_id && <Button size="sm" busy={b('create')} disabled={!!busy} onClick={() => act('create', {}, 'Sent to Shiprocket')}><Icon d={I.truck} size={14} /> Send to Shiprocket</Button>}
            {o.shiprocket_order_id && !o.awb && (
              <>
                <Button size="sm" variant="ghost" busy={b('couriers')} disabled={!!busy} onClick={async () => {
                  const r = await act('couriers', {}, 'Couriers loaded') as { couriers?: typeof couriers } | null
                  if (r?.couriers) { setCouriers(r.couriers); setPick(String((r.couriers.find((c) => c.recommended) || r.couriers[0])?.id || '')) }
                }}>Choose courier</Button>
                <Button size="sm" busy={b('awb')} disabled={!!busy} onClick={() => act('awb', {}, 'Courier assigned')}>Auto-assign best courier</Button>
              </>
            )}
            {o.awb && <Button size="sm" variant="ghost" busy={b('pickup')} disabled={!!busy} onClick={() => act('pickup', {}, 'Pickup requested')}>Schedule pickup</Button>}
            {o.awb && <Button size="sm" variant="ghost" busy={b('label')} disabled={!!busy} onClick={async () => { const r = await act('label', {}, 'Label ready') as { url?: string } | null; if (r?.url) window.open(r.url, '_blank', 'noopener') }}><Icon d={I.print} size={14} /> Shipping label</Button>}
            {o.awb && <Button size="sm" variant="ghost" busy={b('track')} disabled={!!busy} onClick={() => act('track', {}, 'Tracking updated')}><Icon d={I.refresh} size={14} /> Update tracking</Button>}
            {o.shiprocket_order_id && !['shipped', 'out_for_delivery', 'delivered'].includes(o.status) && (
              <Button size="sm" variant="quiet" className="a-danger-text" disabled={!!busy} onClick={() => act('cancel-shipment', {}, 'Shipment cancelled')}>Cancel shipment</Button>
            )}
          </div>

          {couriers && !o.awb && (
            <div className="a-couriers">
              {couriers.length === 0 ? <p className="a-muted">No courier serves this route for this parcel.</p> : (
                <>
                  <ul>
                    {couriers.map((c) => (
                      <li key={c.id}>
                        <label className={cx(String(c.id) === pick && 'is-on')}>
                          <input type="radio" name="courier" checked={String(c.id) === pick} onChange={() => setPick(String(c.id))} />
                          <span className="a-couriers__name">{c.name} {c.recommended && <Pill tone="gold">Recommended</Pill>}</span>
                          <span className="a-muted a-small">{c.etd ? `ETA ${c.etd}` : c.days ? `${c.days} days` : ''}</span>
                          <span className="num a-strong">{inr(c.rate)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <Button size="sm" busy={b('awb')} disabled={!pick || !!busy} onClick={async () => { const r = await act('awb', { courierId: Number(pick) }, 'Courier assigned'); if (r) setCouriers(null) }}>Assign this courier</Button>
                </>
              )}
            </div>
          )}
          <p className="a-hint">Courier scans (picked up, in transit, delivered, RTO) move the order automatically via the Shiprocket webhook; a daily check catches anything missed.</p>
        </div>
      )}
    </Section>
  )
}

/* ─────────── Payment + refunds ─────────── */
function PaymentPanel({ o, info, busy, run, paidOnline }: { o: AdminOrder; info: OrderInfo; busy: string; run: Run; paidOnline: boolean }) {
  const [refund, setRefund] = useState<{ full: boolean; amount: string; reason: string } | null>(null)
  const [ask, setAsk] = useState(false)
  const amount = refund ? (refund.full ? info.refundable : Number(refund.amount) || 0) : 0
  const tone = { processed: 'ok', pending: 'warn', failed: 'bad' } as const

  return (
    <Section title="Payment" aside={<PaymentPill status={o.payment_status} method={o.payment_method} />}>
      <dl className="a-kv">
        <div><dt>Method</dt><dd>{o.payment_method === 'cod' ? 'Cash on Delivery' : 'Online (Razorpay)'}</dd></div>
        <div><dt>Amount</dt><dd className="num">{inr(o.total)}</dd></div>
        {o.razorpay_payment_id && <div><dt>Razorpay payment</dt><dd className="num a-break">{o.razorpay_payment_id}</dd></div>}
        {!!o.payment_attempts && <div><dt>Failed attempts</dt><dd>{o.payment_attempts}{o.last_payment_error ? ` · ${o.last_payment_error}` : ''}</dd></div>}
        {!!o.refunded_amount && <div><dt>Refunded</dt><dd className="num">{inr(o.refunded_amount)}</dd></div>}
      </dl>

      <div className="a-row" style={{ marginTop: 14 }}>
        {o.razorpay_order_id && ['pending', 'failed'].includes(o.payment_status) && (
          <Button size="sm" variant="ghost" busy={busy === 'reconcile'} disabled={!!busy} onClick={() => run('reconcile', () => admin.action(o.id, 'reconcile'), 'Checked with Razorpay')}><Icon d={I.refresh} size={14} /> Check with Razorpay</Button>
        )}
        {paidOnline && info.refundable > 0 && !refund && <Button size="sm" variant="ghost" onClick={() => setRefund({ full: true, amount: '', reason: '' })}>Refund…</Button>}
      </div>
      {o.payment_method === 'cod' && <p className="a-hint">COD — the courier collects the money and Shiprocket remits it to you.</p>}

      {refund && (
        <div className="a-subpanel">
          <div className="a-row">
            <label className="a-radio"><input type="radio" checked={refund.full} onChange={() => setRefund({ ...refund, full: true })} /> Full ({inr(info.refundable)})</label>
            <label className="a-radio"><input type="radio" checked={!refund.full} onChange={() => setRefund({ ...refund, full: false })} /> Partial</label>
          </div>
          {!refund.full && <Field label="Amount (₹)" hint={`up to ${inr(info.refundable)}`}><input type="number" min={1} max={info.refundable} value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} /></Field>}
          <Field label="Reason" hint="shown on the timeline"><input value={refund.reason} onChange={(e) => setRefund({ ...refund, reason: e.target.value })} placeholder="e.g. Returned / out of stock" /></Field>
          <div className="a-row">
            <Button variant="danger" size="sm" disabled={!(amount > 0 && amount <= info.refundable) || !!busy} onClick={() => setAsk(true)}>Refund {amount > 0 ? inr(amount) : ''}</Button>
            <Button variant="quiet" size="sm" onClick={() => setRefund(null)}>Close</Button>
          </div>
        </div>
      )}

      {info.refunds.length > 0 && (
        <ul className="a-refunds">
          {info.refunds.map((r) => (
            <li key={r.id}><span className="num a-strong">{inr(r.amount)}</span><Pill tone={tone[r.status]}>{r.status}</Pill><span className="a-muted a-small">{r.reason}</span><time className="a-muted a-small">{when(r.created_at)}</time></li>
          ))}
        </ul>
      )}

      <Confirm
        open={ask}
        danger
        busy={busy === 'refund'}
        title={`Refund ${inr(amount)}?`}
        confirmLabel="Refund now"
        body={<p>Razorpay returns the money to the customer’s original payment method (usually 5–7 working days). This can’t be undone.</p>}
        onConfirm={async () => {
          const r = await run('refund', () => admin.action(o.id, 'refund', { amount: refund?.full ? undefined : amount, reason: refund?.reason || '' }), 'Refund started')
          setAsk(false)
          if (r) setRefund(null)
        }}
        onClose={() => setAsk(false)}
      />
    </Section>
  )
}

/* ─────────── Customer emails ─────────── */
function EmailPanel({ o, on, busy, run }: { o: AdminOrder; on: boolean; busy: string; run: Run }) {
  const [kind, setKind] = useState('confirmed')
  return (
    <Section title="Customer emails" aside={<Pill tone={on ? 'ok' : 'muted'}>{on ? 'On' : 'Off'}</Pill>}>
      {!on ? (
        <p className="a-hint">Emails are not being sent. Add BREVO_API_KEY and MAIL_FROM_EMAIL (a sender verified in Brevo) in Vercel, then redeploy.</p>
      ) : (
        <>
          <p className="a-hint" style={{ marginTop: 0 }}>Sent automatically to {o.customer?.email}. Resend one:</p>
          <div className="a-row">
            <select className="a-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Email to resend">
              <option value="confirmed">Order confirmation</option>
              <option value="shipped">Shipped</option>
              <option value="out_for_delivery">Out for delivery</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <Button size="sm" variant="ghost" busy={busy === 'email'} disabled={!!busy} onClick={() => run('email', () => admin.action(o.id, 'email', { kind }), 'Email sent')}>Resend</Button>
          </div>
        </>
      )}
    </Section>
  )
}
