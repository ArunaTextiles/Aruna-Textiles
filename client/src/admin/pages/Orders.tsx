import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useOrders } from '../AdminApp'
import { inr, when, type AdminOrder } from '../api'
import { Button, Empty, Icon, I, PaymentPill, StatusPill, cx } from '../ui'

const VIEWS: { id: string; label: string; match: (o: AdminOrder) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'fulfil', label: 'To fulfil', match: (o) => ['placed', 'confirmed', 'packed'].includes(o.status) },
  { id: 'transit', label: 'In transit', match: (o) => ['shipped', 'out_for_delivery'].includes(o.status) },
  { id: 'delivered', label: 'Delivered', match: (o) => o.status === 'delivered' },
  { id: 'unpaid', label: 'Awaiting payment', match: (o) => o.status === 'awaiting_payment' },
  { id: 'closed', label: 'Cancelled / returned', match: (o) => ['cancelled', 'returned'].includes(o.status) },
]

export default function Orders() {
  const { orders, error, reload } = useOrders()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') || 'all'
  const [q, setQ] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const nav = useNavigate()

  const counts = useMemo(() => Object.fromEntries(VIEWS.map((v) => [v.id, (orders || []).filter(v.match).length])), [orders])
  const list = useMemo(() => {
    const v = VIEWS.find((x) => x.id === view) || VIEWS[0]
    const needle = q.trim().toLowerCase()
    return (orders || []).filter(v.match).filter((o) =>
      !needle || [o.order_no, o.customer?.name, o.customer?.email, o.customer?.phone, o.awb, o.address?.pin].some((f) => String(f || '').toLowerCase().includes(needle)),
    )
  }, [orders, view, q])

  const exportCsv = () => {
    const cols = ['order_no', 'created_at', 'status', 'payment_method', 'payment_status', 'name', 'email', 'phone', 'city', 'state', 'pin', 'items', 'subtotal', 'shipping', 'discount', 'total', 'courier', 'awb']
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = list.map((o) => [o.order_no, o.created_at, o.status, o.payment_method, o.payment_status, o.customer?.name, o.customer?.email, o.customer?.phone, o.address?.city, o.address?.state, o.address?.pin,
      o.items.map((i) => `${i.name} x${i.qty}`).join('; '), o.subtotal, o.shipping, o.discount || 0, o.total, o.courier, o.awb].map(cell).join(','))
    const blob = new Blob([[cols.join(','), ...rows].join('\n')], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `aruna-orders-${view}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <div className="a-pagehead">
        <div><h1>Orders</h1><p className="a-sub">{orders ? `${orders.length} most recent orders` : 'Loading…'}</p></div>
        <div className="a-pagehead__actions">
          <Button variant="ghost" size="sm" busy={refreshing} onClick={async () => { setRefreshing(true); await reload(); setRefreshing(false) }}><Icon d={I.refresh} size={14} /> Refresh</Button>
          <Button variant="ghost" size="sm" disabled={!list.length} onClick={exportCsv}>Export CSV</Button>
        </div>
      </div>
      {error && <p className="a-err">{error}</p>}

      <div className="a-tabs" role="tablist">
        {VIEWS.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} className={cx('a-tab', view === v.id && 'is-on')} onClick={() => setParams(v.id === 'all' ? {} : { view: v.id })}>
            {v.label} <span>{counts[v.id] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="a-search">
        <Icon d={I.search} size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order no., name, email, phone, PIN or AWB" aria-label="Search orders" />
      </div>

      {!orders ? <p className="a-muted">Loading orders…</p> : list.length === 0 ? <Empty>No orders here.</Empty> : (
        <>
          <div className="a-tablewrap a-hide-sm">
            <table className="a-table a-table--click">
              <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Placed</th><th>Payment</th><th>Status</th><th className="r">Total</th></tr></thead>
              <tbody>
                {list.map((o) => (
                  <tr key={o.id} onClick={() => nav(`/admin/orders/${o.id}`)}>
                    <td><Link to={`/admin/orders/${o.id}`} className="a-strong num" onClick={(e) => e.stopPropagation()}>{o.order_no}</Link></td>
                    <td>{o.customer?.name}<div className="a-muted a-small">{o.address?.city}{o.address?.pin ? ` · ${o.address.pin}` : ''}</div></td>
                    <td className="a-small">{o.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}</td>
                    <td className="a-muted a-small">{when(o.created_at)}</td>
                    <td><PaymentPill status={o.payment_status} method={o.payment_method} /></td>
                    <td><StatusPill status={o.status} /></td>
                    <td className="r num a-strong">{inr(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="a-cards a-show-sm">
            {list.map((o) => (
              <li key={o.id}>
                <Link to={`/admin/orders/${o.id}`} className="a-ocard">
                  <div className="a-ocard__top"><b className="num">{o.order_no}</b><span className="num a-strong">{inr(o.total)}</span></div>
                  <div className="a-small">{o.customer?.name} · {o.items.reduce((n, i) => n + i.qty, 0)} item(s) · {when(o.created_at)}</div>
                  <div className="a-ocard__pills"><StatusPill status={o.status} /><PaymentPill status={o.payment_status} method={o.payment_method} /></div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
