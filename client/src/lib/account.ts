// Account / order-history data. Reads the signed-in customer's own orders straight from
// Supabase (RLS restricts it to user_id = auth.uid()); falls back to the last order stored
// in the session so the screens still render even when the database is slow.
import { hasSupabase, supabase } from './supabase'
import { api } from './api'
import type { CartItem, Order } from './types'

const SESSION_KEY = 'aruna-last-order'
const ORDER_COLS = 'id, order_no, status, payment_status, payment_method, customer, address, items, subtotal, shipping, discount, total, coupon, courier, tracking_no, awb, tracking_url, note, refunded_amount, created_at'

/**
 * Kridhya fallback: create the order directly in the database when the order service
 * (API) is unreachable. Runs create_order (security definer) via the anon key; for COD
 * this is a real, trackable order the team confirms — no payment is taken.
 * Returns the order number.
 */
export async function placeOrderDirect(input: {
  customer: { name: string; email: string; phone: string }
  address: Record<string, string>
  items: { slug: string; size?: string; qty: number }[]
  note: string
  payment: 'cod' | 'online'
  shipping: number
  discount: number
  coupon?: string
  userId?: string
}): Promise<string> {
  const sb = supabase()
  const { data, error } = await sb.rpc('create_order', {
    p: {
      customer: input.customer,
      address: input.address,
      items: input.items,
      note: input.note,
      payment: input.payment,
      shipping: input.shipping,
      discount: input.discount,
      coupon: input.coupon || null,
    },
  })
  if (error) throw new Error(error.message)
  // link to the signed-in customer so it shows under My Orders (same as the server does)
  if (input.userId && data?.id) {
    try {
      await sb.rpc('attach_order_user', { p_order: data.id, p_user: input.userId })
    } catch {
      /* non-fatal: the order still exists, it just won't be listed under the account */
    }
  }
  return data.order_no
}

function mapRow(r: Record<string, unknown>): Order {
  const items = (r.items as Order['items']) || []
  return {
    id: String(r.id),
    orderNo: String(r.order_no),
    status: (r.status as Order['status']) || 'placed',
    paymentStatus: (r.payment_status as Order['paymentStatus']) || 'pending',
    paymentMethod: (r.payment_method as Order['paymentMethod']) || 'online',
    customer: (r.customer as Order['customer']) || { name: '', email: '', phone: '' },
    address: (r.address as Order['address']) || ({} as Order['address']),
    items,
    subtotal: Number(r.subtotal || 0),
    shipping: Number(r.shipping || 0),
    discount: Number(r.discount || 0),
    coupon: r.coupon ? String(r.coupon) : undefined,
    total: Number(r.total || 0),
    refundedAmount: Number(r.refunded_amount || 0),
    courier: r.courier ? String(r.courier) : undefined,
    trackingNo: r.tracking_no ? String(r.tracking_no) : r.awb ? String(r.awb) : undefined,
    note: r.note ? String(r.note) : undefined,
    trackingUrl: r.tracking_url ? String(r.tracking_url) : undefined,
    createdAt: String(r.created_at),
  }
}

/** A single order by its number (for the tracking page) — Supabase first, then session. */
export async function orderByNo(orderNo: string): Promise<Order | null> {
  if (hasSupabase) {
    const { data } = await supabase()
      .from('orders')
      .select(ORDER_COLS)
      .eq('order_no', orderNo)
      .limit(1)
    const row = data?.[0]
    if (row) return mapRow(row as Record<string, unknown>)
  }
  const all = await myOrders().catch(() => sessionOrders())
  return all.find((o) => o.orderNo === orderNo) || null
}

export interface TimelineEntry { status: string; at: string; note: string | null }

/** Real status history for the tracking page (db/009_order_timeline.sql). [] when unavailable. */
export async function orderTimeline(orderNo: string): Promise<TimelineEntry[]> {
  if (!hasSupabase) return []
  const { data, error } = await supabase().rpc('order_timeline', { p_order_no: orderNo })
  return !error && Array.isArray(data) ? (data as TimelineEntry[]) : []
}

/** The customer's own orders, newest first (Supabase RLS scopes to the signed-in user). */
export async function myOrders(): Promise<Order[]> {
  if (hasSupabase) {
    const { data, error } = await supabase()
      .from('orders')
      .select(ORDER_COLS)
      .order('created_at', { ascending: false })
      .limit(50)
    if (!error) {
      // DB is the source of truth — only surface session orders when the DB can't be reached
      const rows = (data || []) as Record<string, unknown>[]
      return rows.map(mapRow)
    }
  }
  const session = lastSessionOrder()
  return session ? [session] : []
}

export function lastSessionOrder(): Order | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Order) : null
  } catch {
    return null
  }
}

export function rememberOrder(o: Order | null) {
  try {
    if (o) sessionStorage.setItem(SESSION_KEY, JSON.stringify(o))
  } catch {
    /* storage blocked — ignore */
  }
}

function sessionOrders(): Order[] {
  const o = lastSessionOrder()
  return o ? [o] : []
}

/** Access token for the signed-in user (for retry-payment calls). */
export async function accessToken() {
  if (!hasSupabase) return ''
  const { data } = await supabase().auth.getSession()
  return data.session?.access_token || ''
}

// ── saved bag + checkout details (Supabase, cross-device — db/006_customer_bag.sql) ──
// Mirrors the Kridhya reference (loadCart/saveCart/loadProfile/saveProfile): the exact
// items a shopper entered before signing in are stored on their account, so on any
// device / browser profile after sign-in the bag is waiting. RLS scopes every row
// to auth.uid() — the anon key can't read or write other people's data.

export interface SavedBagItem { slug: string; size?: string; qty: number }

/** The signed-in user's id, or null when there is no live session. */
async function sessionUserId(): Promise<string | null> {
  const { data } = await supabase().auth.getSession()
  return data.session?.user?.id || null
}

export async function loadSavedBag(): Promise<SavedBagItem[] | null> {
  if (!hasSupabase) return null
  const userId = await sessionUserId()
  if (!userId) return null
  const { data } = await supabase().from('carts').select('items').eq('user_id', userId).maybeSingle()
  return Array.isArray(data?.items) ? (data.items as SavedBagItem[]) : []
}

export async function saveSavedBag(items: SavedBagItem[]): Promise<void> {
  if (!hasSupabase) return
  const userId = await sessionUserId()
  if (!userId) return
  await supabase().from('carts').upsert({
    user_id: userId,
    items,
    updated_at: new Date().toISOString(),
  })
}

export interface SavedProfile { name?: string; phone?: string; address?: { line1?: string; line2?: string; city?: string; state?: string; pin?: string } }

export async function loadProfile(): Promise<SavedProfile | null> {
  if (!hasSupabase) return null
  const userId = await sessionUserId()
  if (!userId) return null
  const { data } = await supabase().from('customer_profiles').select('name, phone, address').eq('user_id', userId).maybeSingle()
  if (!data) return null
  return {
    name: data.name || '',
    phone: data.phone || '',
    address: (data.address || {}) as SavedProfile['address'],
  }
}

export async function saveProfile(profile: SavedProfile): Promise<void> {
  if (!hasSupabase) return
  const userId = await sessionUserId()
  if (!userId) return
  await supabase().from('customer_profiles').upsert({
    user_id: userId,
    name: profile.name || null,
    phone: profile.phone || null,
    address: profile.address || null,
    updated_at: new Date().toISOString(),
  })
}

/**
 * Rebuild full CartItems from a saved bag (the DB stores only slug + size + qty —
 * the live catalogue stays the source of truth for prices/images; items whose
 * product no longer exists are dropped). Parallel fetches so a slow item can't
 * serialize the whole restore.
 */
export async function rehydrateBag(saved: SavedBagItem[]): Promise<CartItem[]> {
  if (!saved.length) return []
  const results = await Promise.allSettled(saved.map((s) => api.getProduct(s.slug)))
  const out: CartItem[] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.product) {
      const s = saved[i]
      out.push({ product: r.value.product, qty: s.qty, size: s.size })
    }
  })
  return out
}
