import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { adminSignOut, adminStatus, admin, type AdminOrder } from './api'
import { BrandMark, Icon, I, cx } from './ui'
import Login from './Login'
import Dashboard from './pages/Dashboard'
import Orders from './pages/Orders'
import OrderView from './pages/OrderView'
import Products from './pages/Products'
import Requests from './pages/Requests'
import './admin.css'

// ── shared orders store (one fetch, refreshed every minute and after every action) ──
interface OrdersCtx { orders: AdminOrder[] | null; error: string; reload: () => Promise<void> }
const Ctx = createContext<OrdersCtx>({ orders: null, error: '', reload: async () => {} })
export const useOrders = () => useContext(Ctx)

function OrdersProvider({ children, onExpired }: { children: React.ReactNode; onExpired: () => void }) {
  const [orders, setOrders] = useState<AdminOrder[] | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    try {
      setOrders(await admin.orders())
      setError('')
    } catch (e) {
      if ((e as { status?: number }).status === 403) onExpired()
      setError((e as Error).message)
    }
  }, [onExpired])
  useEffect(() => {
    reload()
    const t = setInterval(reload, 60_000)
    return () => clearInterval(t)
  }, [reload])
  return <Ctx.Provider value={{ orders, error, reload }}>{children}</Ctx.Provider>
}

const NAV = [
  { to: '/admin', label: 'Overview', icon: I.home, end: true },
  { to: '/admin/orders', label: 'Orders', icon: I.bag },
  { to: '/admin/products', label: 'Products', icon: I.box },
  { to: '/admin/requests', label: 'Custom requests', icon: I.mail },
]

export default function AdminApp() {
  const [state, setState] = useState<'checking' | 'signed-out' | 'needs-code' | 'in'>('checking')
  const [email, setEmail] = useState('')

  const check = useCallback(async () => {
    const s = await adminStatus()
    setEmail(s.email || '')
    setState(s.admin && s.verified ? 'in' : s.admin ? 'needs-code' : 'signed-out')
  }, [])

  useEffect(() => {
    const prev = document.title
    document.title = 'Admin · Aruna Textile'
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow'
    document.head.appendChild(robots)
    check()
    return () => { document.title = prev; robots.remove() }
  }, [check])

  const expired = useCallback(() => setState('signed-out'), [])

  if (state === 'checking') return <div className="adm"><p className="a-center">Checking your session…</p></div>
  if (state !== 'in') return <div className="adm"><Login pendingCode={state === 'needs-code'} onVerified={check} /></div>

  return (
    <div className="adm">
      <OrdersProvider onExpired={expired}>
        <Shell email={email} onSignOut={async () => { await adminSignOut(); setState('signed-out') }} />
      </OrdersProvider>
    </div>
  )
}

function Shell({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { orders } = useOrders()
  useEffect(() => setOpen(false), [pathname])
  const toFulfil = orders?.filter((o) => ['placed', 'confirmed', 'packed'].includes(o.status)).length || 0

  return (
    <div className="a-shell">
      <aside className={cx('a-side', open && 'is-open')}>
        <Link to="/admin" className="a-side__brand" aria-label="Aruna Textiles admin — overview">
          <BrandMark size="md" label="Admin dashboard" />
        </Link>
        <nav className="a-side__nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('a-side__link', isActive && 'is-active')}>
              <Icon d={n.icon} size={17} /> {n.label}
              {n.to === '/admin/orders' && toFulfil > 0 && <span className="a-count">{toFulfil}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="a-side__foot">
          <a href="/" target="_blank" rel="noreferrer" className="a-side__link"><Icon d={I.ext} size={17} /> View store</a>
          <p className="a-side__who" title={email}>{email}</p>
          <button className="a-side__link" onClick={onSignOut}><Icon d={I.out} size={17} /> Sign out</button>
        </div>
      </aside>
      {open && <div className="a-scrim" onClick={() => setOpen(false)} />}

      <div className="a-main">
        <header className="a-top">
          <button className="a-top__menu" aria-label="Open menu" onClick={() => setOpen(true)}><Icon d={I.menu} size={20} /></button>
          <Link to="/admin" className="a-top__brand" aria-label="Overview"><BrandMark size="sm" /></Link>
        </header>
        <main className="a-page">
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="orders" element={<Orders />} />
            <Route path="orders/:id" element={<OrderView />} />
            <Route path="products" element={<Products />} />
            <Route path="requests" element={<Requests />} />
            <Route path="*" element={<p className="a-center">Page not found. <Link to="/admin">Back to overview</Link></p>} />
          </Routes>
        </main>
      </div>
    </div>
  )
}
