import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { adminSignOut, adminStatus, admin, type AdminOrder } from './api'
import { Icon, I, cx } from './ui'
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

// Compact brand lockup (brand rule: icon-only mark in small spaces, original colours on a light tile)
function Lockup() {
  return (
    <span className="a-lockup">
      <span className="a-lockup__tile"><img src="/images/brand/aruna-mark.png" alt="" /></span>
      <span className="a-lockup__word"><b>Aruna</b><small>Textiles</small></span>
      <span className="a-lockup__tag">Admin</span>
    </span>
  )
}

function Shell({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { orders } = useOrders()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const toFulfil = orders?.filter((o) => ['placed', 'confirmed', 'packed'].includes(o.status)).length || 0
  const initial = (email || 'A').trim().charAt(0).toUpperCase()

  return (
    <div className="a-shell">
      <aside className={cx('a-side', open && 'is-open')} aria-label="Admin navigation">
        <div className="a-side__head">
          <Link to="/admin" className="a-side__brand" aria-label="Aruna Textiles admin — overview"><Lockup /></Link>
          <button className="a-side__close" aria-label="Close menu" onClick={() => setOpen(false)}>✕</button>
        </div>

        <nav className="a-side__nav">
          <p className="a-side__group">Store</p>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} title={n.label} className={({ isActive }) => cx('a-side__link', isActive && 'is-active')}>
              <Icon d={n.icon} size={18} />
              <span className="a-side__label">{n.label}</span>
              {n.to === '/admin/orders' && toFulfil > 0 && <span className="a-count" aria-label={`${toFulfil} to fulfil`}>{toFulfil}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="a-side__foot">
          <a href="/" target="_blank" rel="noreferrer" className="a-side__link" title="View store"><Icon d={I.ext} size={18} /><span className="a-side__label">View store</span></a>
          <div className="a-side__user" title={email}>
            <span className="a-side__avatar" aria-hidden="true">{initial}</span>
            <span className="a-side__label a-side__email">{email}</span>
            <button className="a-side__out" onClick={onSignOut} title="Sign out" aria-label="Sign out"><Icon d={I.out} size={17} /></button>
          </div>
          <p className="a-side__tagline">Handwoven rugs &amp; carpets<br />Panipat, India</p>
        </div>
      </aside>
      {open && <div className="a-scrim" onClick={() => setOpen(false)} />}

      <div className="a-main">
        <header className="a-top">
          <button className="a-top__menu" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Icon d={I.menu} size={20} /></button>
          <Link to="/admin" className="a-top__brand" aria-label="Overview"><Lockup /></Link>
          <a href="/" target="_blank" rel="noreferrer" className="a-top__store" aria-label="View store"><Icon d={I.ext} size={18} /></a>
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
