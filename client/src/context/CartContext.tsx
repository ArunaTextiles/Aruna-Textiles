import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { hasSupabase } from '../lib/supabase'
import { loadSavedBag, saveSavedBag, rehydrateBag } from '../lib/account'
import type { CartItem, Product } from '../lib/types'

interface CartCtx {
  items: CartItem[]
  count: number
  subtotal: number
  open: boolean
  setOpen: (v: boolean) => void
  add: (product: Product, qty?: number, size?: string) => void
  remove: (id: string, size?: string) => void
  setQty: (id: string, qty: number, size?: string) => void
  clear: () => void
}

const Ctx = createContext<CartCtx | null>(null)
const KEY = 'aruna-cart'

// merge two bags: union of items, higher quantity wins, local product data wins (fresh catalogue)
function mergeBag(local: CartItem[], hydrated: CartItem[]): CartItem[] {
  const key = (i: CartItem) => `${i.product.slug}__${i.size || ''}`
  const byKey = new Map(hydrated.map((i) => [key(i), i]))
  local.forEach((i) => {
    const k = key(i)
    const prev = byKey.get(k)
    byKey.set(k, { ...i, qty: Math.max(i.qty, prev?.qty || 0) })
  })
  return [...byKey.values()]
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]')
    } catch {
      return []
    }
  })
  const [open, setOpen] = useState(false)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(items))
  }, [items])

  // ── signed-in customer: the bag is saved to their account (Supabase `carts`, db/006) ──
  // Kridhya pattern: on sign-in the saved bag and this device's bag are merged (higher qty
  // wins) so the shopper picks up exactly where they left off on ANY device/profile, then
  // every change is saved back. The items entered BEFORE sign-in are never lost.
  const { user } = useAuth()
  const syncedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!user || !hasSupabase) {
      syncedFor.current = null
      return
    }
    if (syncedFor.current === user.id) return
    let live = true
    ;(async () => {
      try {
        const saved = await loadSavedBag()
        if (!live) return
        const hydrated = saved && saved.length ? await rehydrateBag(saved) : []
        if (!live) return
        if (hydrated.length) {
          const merged = mergeBag(items, hydrated)
          setItems(merged)
          // Persist the MERGED bag (guest + saved) so nothing on either side is lost,
          // and the account immediately becomes the source of truth on any device.
          saveSavedBag(merged.map((i) => ({ slug: i.product.slug, size: i.size, qty: i.qty }))).catch(() => {})
        } else {
          // Guest bag → account: no saved cart yet, so upload this device's items on
          // sign-in (spec §C: "associate the guest cart with the authenticated account").
          saveSavedBag(items.map((i) => ({ slug: i.product.slug, size: i.size, qty: i.qty }))).catch(() => {})
        }
      } catch {
        /* bag table missing / API down — keep the local bag, still mark synced */
      }
      syncedFor.current = user.id
    })()
    return () => { live = false }
  }, [user])

  useEffect(() => {
    if (!user || !hasSupabase || syncedFor.current !== user.id) return
    const t = setTimeout(() => {
      saveSavedBag(items.map((i) => ({ slug: i.product.slug, size: i.size, qty: i.qty }))).catch(() => {})
    }, 600)
    return () => clearTimeout(t)
  }, [items, user])

  const value = useMemo<CartCtx>(() => {
    const key = (id: string, size?: string) => `${id}__${size || ''}`
    const add = (product: Product, qty = 1, size?: string) =>
      setItems((prev) => {
        const k = key(product.id, size)
        const found = prev.find((i) => key(i.product.id, i.size) === k)
        if (found) return prev.map((i) => (key(i.product.id, i.size) === k ? { ...i, qty: i.qty + qty } : i))
        return [...prev, { product, qty, size }]
      })
    const remove = (id: string, size?: string) =>
      setItems((prev) => prev.filter((i) => key(i.product.id, i.size) !== key(id, size)))
    const setQty = (id: string, qty: number, size?: string) =>
      setItems((prev) =>
        qty <= 0
          ? prev.filter((i) => key(i.product.id, i.size) !== key(id, size))
          : prev.map((i) => (key(i.product.id, i.size) === key(id, size) ? { ...i, qty } : i)),
      )
    return {
      items,
      count: items.reduce((n, i) => n + i.qty, 0),
      subtotal: items.reduce((n, i) => n + i.product.price * i.qty, 0),
      open,
      setOpen,
      add,
      remove,
      setQty,
      clear: () => setItems([]),
    }
  }, [items, open])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useCart = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useCart outside provider')
  return c
}
