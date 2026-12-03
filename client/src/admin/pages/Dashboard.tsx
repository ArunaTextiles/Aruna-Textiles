import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useOrders } from '../AdminApp'
import { inr, storeConfig, when, type StoreConfig } from '../api'
import { Empty, PaymentPill, Pill, Section, StatusPill } from '../ui'

const COUNTED = (s: string, p: string) => !['cancelled', 'awaiting_payment'].includes(s) && !['failed'].includes(p)

export default function Dashboard() {
  const { orders, error } = useOrders()
  const [cfg, setCfg] = useState<StoreConfig | null>(null)
  useEffect(() => { storeConfig().then(setCfg).catch(() => {}) }, [])

  const stats = useMemo(() => {
    const list = orders || []
    const now = Date.now()
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const in30 = list.filter((o) => now - new Date(o.created_at).getTime() < 30 * 86400_000 && COUNTED(o.status, o.payment_status))
    return {
      todayCount: list.filter((o) => new Date(o.created_at) >= today && COUNTED(o.status, o.payment_status)).length,
      revenue30: in30.reduce((n, o) => n + o.total - (o.refunded_amount || 0), 0),
      orders30: in30.length,
      avg30: in30.length ? Math.round(in30.reduce((n, o) => n + o.total, 0) / in30.length) : 0,
      toFulfil: list.filter((o) => ['placed', 'confirmed', 'packed'].includes(o.status)),
      inTransit: list.filter((o) => ['shipped', 'out_for_delivery'].includes(o.status)).length,
      unpaid: list.filter((o) => o.status === 'awaiting_payment').length,
    }
  }, [orders])

  return (
    <>
      <div className="a-pagehead">
        <div>
          <h1>Overview</h1>
          <p className="a-sub">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </div>
      {error && <p className="a-err">{error}</p>}

      <div className="a-kpis">
        <Kpi label="Revenue · 30 days" value={orders ? inr(stats.revenue30) : '—'} sub={`${stats.orders30} orders · avg ${inr(stats.avg30)}`} />
        <Kpi label="To fulfil" value={orders ? String(stats.toFulfil.length) : '—'} sub="new, confirmed or packed" accent={stats.toFulfil.length > 0} to="/admin/orders?view=fulfil" />
        <Kpi label="In transit" value={orders ? String(stats.inTransit) : '—'} sub="shipped / out for delivery" to="/admin/orders?view=transit" />
        <Kpi label="Orders today" value={orders ? String(stats.todayCount) : '—'} sub={stats.unpaid ? `${stats.unpaid} awaiting payment` : 'all paid or COD'} />
      </div>

      <div className="a-grid2">
        <Section title="Needs your attention" aside={<Link to="/admin/orders?view=fulfil" className="a-link">All orders →</Link>}>
          {!orders ? <p className="a-muted">Loading…</p> : stats.toFulfil.length === 0 ? (
            <Empty>Nothing waiting — every order is on its way. 🎉</Empty>
          ) : (
            <ul className="a-list">
              {stats.toFulfil.slice(0, 8).map((o) => (
                <li key={o.id}>
                  <Link to={`/admin/orders/${o.id}`} className="a-list__row">
                    <div className="a-list__main">
                      <b className="num">{o.order_no}</b>
                      <span>{o.customer?.name} · {o.items.reduce((n, i) => n + i.qty, 0)} item(s) · {when(o.created_at)}</span>
                    </div>
                    <div className="a-list__side">
                      <span className="num">{inr(o.total)}</span>
                      <StatusPill status={o.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Store setup" hint="What checkout can offer right now">
          {!cfg ? <p className="a-muted">Checking…</p> : (
            <ul className="a-checks">
              <Check ok={cfg.ready} label="Database connected" fix="Set SUPABASE_URL and SUPABASE_SECRET_KEY in Vercel." />
              <Check ok={cfg.onlinePayments} label={`Online payments (Razorpay${cfg.razorpayMode === 'test' ? ' — TEST mode' : ''})`} warn={cfg.razorpayMode === 'test'} fix="Set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (live keys start with rzp_live_)." />
              <Check ok={cfg.cod} label="Cash on Delivery" fix="COD_ENABLED=false turns it off." />
              <Check ok={cfg.shiprocket} label="Shiprocket live rates & shipments" fix={`Off: flat ${inr(cfg.flatShipping)} shipping. Set SHIPROCKET_EMAIL / PASSWORD / PICKUP_PINCODE.`} />
              <Check ok={cfg.emails} label="Customer emails (Brevo)" fix="Set BREVO_API_KEY and MAIL_FROM_EMAIL." />
            </ul>
          )}
        </Section>
      </div>

      <Section title="Latest orders" aside={<Link to="/admin/orders" className="a-link">View all →</Link>}>
        {!orders ? <p className="a-muted">Loading…</p> : orders.length === 0 ? <Empty>No orders yet.</Empty> : (
          <div className="a-tablewrap">
            <table className="a-table">
              <thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th>Payment</th><th>Status</th><th className="r">Total</th></tr></thead>
              <tbody>
                {orders.slice(0, 6).map((o) => (
                  <tr key={o.id}>
                    <td><Link to={`/admin/orders/${o.id}`} className="a-strong num">{o.order_no}</Link></td>
                    <td>{o.customer?.name}</td>
                    <td className="a-muted">{when(o.created_at)}</td>
                    <td><PaymentPill status={o.payment_status} method={o.payment_method} /></td>
                    <td><StatusPill status={o.status} /></td>
                    <td className="r num">{inr(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  )
}

function Kpi({ label, value, sub, accent, to }: { label: string; value: string; sub: string; accent?: boolean; to?: string }) {
  const inner = (
    <>
      <span className="a-kpi__lbl">{label}</span>
      <span className="a-kpi__val num">{value}</span>
      <span className="a-kpi__sub">{sub}</span>
    </>
  )
  return to ? <Link to={to} className={`a-kpi ${accent ? 'is-accent' : ''}`}>{inner}</Link> : <div className="a-kpi">{inner}</div>
}

function Check({ ok, warn, label, fix }: { ok: boolean; warn?: boolean; label: string; fix: string }) {
  return (
    <li>
      <Pill tone={ok ? (warn ? 'warn' : 'ok') : 'muted'}>{ok ? (warn ? 'Test' : 'On') : 'Off'}</Pill>
      <div><b>{label}</b>{(!ok || warn) && <span>{fix}</span>}</div>
    </li>
  )
}
