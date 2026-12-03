import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { orderByNo, orderTimeline, type TimelineEntry } from '../lib/account'
import { ORDER_STAGES, fmtDateTime, stageIndex } from '../lib/orders'
import { fmtINR } from '../lib/api'
import { openInvoice } from '../lib/invoice'
import { useCart } from '../context/CartContext'
import type { Order, Product } from '../lib/types'

const WA = (import.meta.env.VITE_WHATSAPP_NUMBER || '919999999999').replace(/\D/g, '')

const HEADLINE: Record<string, { title: string; sub: string }> = {
  awaiting_payment: { title: 'Waiting for payment', sub: 'Your pieces are held for a short while. Complete the payment from My Orders to confirm this order.' },
  placed: { title: 'Order received', sub: 'Thank you — we have your order and will confirm it shortly.' },
  confirmed: { title: 'Order confirmed', sub: 'Your rug is being prepared and quality-checked by our team.' },
  packed: { title: 'Packed & ready', sub: 'Your order is packed and waiting for the courier to pick it up.' },
  shipped: { title: 'On its way', sub: 'Your order has left our studio and is with the courier.' },
  out_for_delivery: { title: 'Arriving today', sub: 'Your order is out for delivery. Please keep your phone reachable.' },
  delivered: { title: 'Delivered', sub: 'We hope you love it. Thank you for choosing Aruna Textile.' },
  cancelled: { title: 'Order cancelled', sub: 'This order was cancelled. Any amount paid online is refunded to your original payment method.' },
  returned: { title: 'Returned to us', sub: 'This parcel came back to our studio. We will be in touch with you shortly.' },
}

export default function OrderDetail() {
  const { orderNo } = useParams<{ orderNo: string }>()
  const [o, setO] = useState<Order | null>(null)
  const [events, setEvents] = useState<TimelineEntry[]>([])
  const [err, setErr] = useState('')
  const [again, setAgain] = useState(false)
  const nav = useNavigate()
  const { add } = useCart()

  useEffect(() => {
    if (!orderNo) return
    orderByNo(orderNo)
      .then((r) => {
        if (r) setO(r)
        else setErr('We couldn’t find that order. Check the number, or sign in to view your orders.')
      })
      .catch(() => setErr('Could not load this order just now.'))
    orderTimeline(orderNo).then(setEvents).catch(() => {})
  }, [orderNo])

  // first time each stage was reached (real timestamps from the order history)
  const reached = useMemo(() => {
    const m: Record<string, string> = {}
    for (const e of events) if (!e.note && !m[e.status]) m[e.status] = e.at
    if (o && !m.placed && o.status !== 'awaiting_payment') m.placed = m.placed || o.createdAt
    return m
  }, [events, o])
  const scans = events.filter((e) => e.note).reverse()

  if (err)
    return (
      <div className="page store">
        <div className="wrap trk-empty">
          <p className="muted">{err}</p>
          <Link to="/account" className="s-btn">Go to My Orders</Link>
        </div>
      </div>
    )

  if (!o)
    return (
      <div className="page store">
        <div className="wrap"><p className="muted" style={{ padding: '60px 0' }}>Loading your order…</p></div>
      </div>
    )

  const cur = stageIndex(o.status)
  const off = ['cancelled', 'returned', 'awaiting_payment'].includes(o.status)
  const head = HEADLINE[o.status] || { title: o.status, sub: '' }
  const discount = Number(o.discount || 0)
  const payLabel =
    o.paymentStatus === 'paid' ? 'Paid online'
      : o.paymentStatus === 'refunded' ? 'Refunded'
        : o.paymentStatus === 'partially_refunded' ? 'Partially refunded'
          : o.paymentMethod === 'cod' ? 'Cash on Delivery'
            : 'Payment pending'

  const buyAgain = () => {
    o.items.forEach((it) => {
      const p: Product = {
        id: it.slug || it.name, slug: it.slug || '', name: it.name,
        technique: (it.technique as Product['technique']) || 'Handtufted',
        price: it.price, image: it.image || '', stock: it.qty, published: true,
      }
      add(p, it.qty, it.size)
    })
    setAgain(true)
    setTimeout(() => nav('/cart'), 600)
  }

  const helpMsg = encodeURIComponent(`Hello Aruna Textile, I have a question about my order ${o.orderNo}.`)

  return (
    <div className="page store">
      <div className="wrap">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link to="/account">My Orders</Link><span className="sep">/</span>
          <span className="here">{o.orderNo}</span>
        </nav>

        <header className="trk-head">
          <div>
            <span className="trk-kicker">Order</span>
            <h1 className="num">{o.orderNo}</h1>
            <p className="trk-meta">Placed {fmtDateTime(o.createdAt)} · {o.items.reduce((n, i) => n + i.qty, 0)} item(s) · <b className="num">{fmtINR(o.total)}</b></p>
          </div>
          <button className="trk-btn ghost" onClick={() => openInvoice(o)}><Ico d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" /> Invoice</button>
        </header>

        <div className="od-grid">
          <div>
            {/* ── status ── */}
            <section className={`trk-status ${off ? `is-${o.status}` : ''}`}>
              <div className="trk-hl">
                <h2>{head.title}</h2>
                <p>{head.sub}</p>
                {o.status === 'awaiting_payment' && <Link to="/account" className="trk-btn" style={{ marginTop: 14 }}>Complete payment</Link>}
              </div>

              {!off && (
                <ol className="trk-steps" style={{ ['--p' as string]: Math.max(cur, 0) / (ORDER_STAGES.length - 1) }}>
                  {ORDER_STAGES.map((s, i) => {
                    const state = i < cur ? 'done' : i === cur ? 'now' : ''
                    return (
                      <li key={s.id} className={state}>
                        <span className="trk-dot">{i <= cur ? <Ico d="M5 12l5 5L20 7" /> : null}</span>
                        <span className="trk-lbl">{s.label}</span>
                        <span className="trk-dt">{reached[s.id] ? fmtDateTime(reached[s.id]) : i <= cur ? '' : 'Pending'}</span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            {/* ── shipment ── */}
            {(o.trackingNo || o.courier) && (
              <section className="od-card">
                <h3>Shipment</h3>
                <div className="body">
                  <div className="trk-ship">
                    <div><span>Courier</span><b>{o.courier || '—'}</b></div>
                    <div><span>Tracking no.</span><b className="num">{o.trackingNo || '—'}</b></div>
                    {o.trackingUrl && <a className="trk-btn" href={o.trackingUrl} target="_blank" rel="noreferrer">Track on courier site</a>}
                  </div>
                  {scans.length > 0 && (
                    <ul className="trk-scans">
                      {scans.map((s, i) => (
                        <li key={i}><b>{s.note}</b><span className="num">{fmtDateTime(s.at)}</span></li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* ── items + summary ── */}
            <section className="od-card">
              <h3>Items ({o.items.length})</h3>
              <div className="ord-items">
                {o.items.map((it, i) => (
                  <div className="ord-item" key={i}>
                    {it.image ? <img src={it.image} alt="" loading="lazy" /> : <div className="trk-ph" />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="oi-n">{it.name}</div>
                      <div className="oi-meta">{[it.technique, it.size].filter(Boolean).join(' · ') || 'Aruna Textile'} · Qty {it.qty} × <span className="num">{fmtINR(it.price)}</span></div>
                    </div>
                    <span className="oi-price num">{fmtINR(it.price * it.qty)}</span>
                  </div>
                ))}
              </div>
              <dl className="trk-sum">
                <div><dt>Subtotal</dt><dd className="num">{fmtINR(o.subtotal)}</dd></div>
                {discount > 0 && <div><dt>Discount{o.coupon ? ` (${o.coupon})` : ''}</dt><dd className="num">− {fmtINR(discount)}</dd></div>}
                <div><dt>Shipping</dt><dd className="num">{o.shipping > 0 ? fmtINR(o.shipping) : 'Free'}</dd></div>
                <div className="grand"><dt>Total</dt><dd className="num">{fmtINR(o.total)}</dd></div>
                {!!o.refundedAmount && <div className="refund"><dt>Refunded</dt><dd className="num">− {fmtINR(o.refundedAmount)}</dd></div>}
              </dl>
            </section>
          </div>

          {/* ── right column ── */}
          <aside className="od-col">
            <section className="od-card">
              <h3>Payment</h3>
              <div className="body trk-pay">
                <span className={`badge ${o.paymentStatus === 'paid' ? 'green' : o.paymentStatus === 'pending' && o.paymentMethod === 'online' ? 'amber' : 'grey'}`}>{payLabel}</span>
                <p>{o.paymentMethod === 'cod' ? `Please keep ${fmtINR(o.total)} ready at delivery.` : 'Paid securely via Razorpay.'}</p>
              </div>
            </section>

            <section className="od-card">
              <h3>Delivery address</h3>
              <div className="body">
                <div className="od-deliv">
                  <b>{o.customer.name}</b>
                  {o.address.line1}{o.address.line2 ? `, ${o.address.line2}` : ''}<br />
                  {o.address.city}, {o.address.state} – <span className="num">{o.address.pin}</span>
                  {o.customer.phone && <div style={{ marginTop: 6 }}>Phone: <span className="num">{o.customer.phone}</span></div>}
                </div>
              </div>
            </section>

            <section className="od-card">
              <h3>Need anything?</h3>
              <div className="body od-actions">
                <button className="od-action" onClick={() => openInvoice(o)}><Ico d="M12 3v12M8 11l4 4 4-4M4 21h16" /> Download invoice</button>
                {o.trackingUrl && (
                  <a className="od-action" href={o.trackingUrl} target="_blank" rel="noreferrer"><Ico d="M1 3h15v13H1zM16 8h4l3 3v5h-7z" /> Track shipment</a>
                )}
                <button className="od-action" onClick={buyAgain}><Ico d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18" /> {again ? 'Added to bag ✓' : 'Buy again'}</button>
                <a className="od-action" href={`https://wa.me/${WA}?text=${helpMsg}`} target="_blank" rel="noreferrer"><Ico d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /> Chat with us on WhatsApp</a>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}

const Ico = ({ d }: { d: string }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
