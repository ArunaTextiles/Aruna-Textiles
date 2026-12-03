// Admin sign-in + API client.
// Step 1: Supabase email + password (must be listed in public.admins).
// Step 2: a 6-digit code emailed through Brevo by /api/admin/code, tied to this sign-in session.
// Every admin API call sends the Supabase access token; the server re-checks both steps.
import { hasSupabase, supabase } from '../lib/supabase'
import type { Product } from '../lib/types'

const BASE = import.meta.env.VITE_API_URL || ''

async function token() {
  if (!hasSupabase) return ''
  const { data } = await supabase().auth.getSession()
  return data.session?.access_token || ''
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${BASE}/api/admin/${path}`, {
    method: init.method || (init.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Server error ${res.status}`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return data as T
}

// ── sign-in ──
export interface AdminStatus { admin: boolean; verified: boolean; email?: string; error?: string }

export async function adminStatus(): Promise<AdminStatus> {
  if (!hasSupabase || !(await token())) return { admin: false, verified: false }
  try {
    return await call<AdminStatus>('code', { body: { action: 'status' } })
  } catch (e) {
    return { admin: false, verified: false, error: (e as Error).message }
  }
}

export async function signInWithPassword(email: string, password: string): Promise<{ to: string }> {
  if (!hasSupabase) throw new Error('Supabase is not configured for this build (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).')
  const sb = supabase()
  await sb.auth.signOut().catch(() => {}) // close any half-finished sign-in first
  const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'That email or password is not right.' : /rate|too many/i.test(error.message) ? 'Too many attempts — please wait a few minutes.' : error.message)
  try {
    const r = await call<{ to: string }>('code', { body: { action: 'send' } })
    return r
  } catch (e) {
    await sb.auth.signOut().catch(() => {})
    throw e
  }
}

export const resendCode = () => call<{ to: string }>('code', { body: { action: 'send' } })
export const verifyCode = (code: string) => call<{ verified: boolean; email: string }>('code', { body: { action: 'verify', code } })

// forgot password — works without a session; the answer never reveals whether the email is an admin
export const forgotPassword = (email: string) => call<{ sent: boolean; message: string }>('code', { body: { action: 'forgot', email: email.trim().toLowerCase() } })
export const resetPassword = (email: string, code: string, password: string) =>
  call<{ ok: boolean; message: string }>('code', { body: { action: 'reset', email: email.trim().toLowerCase(), code, password } })
export function passwordProblem(pw: string) {
  if (pw.length < 10) return 'Use at least 10 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.'
  if (/^(password|12345678|qwerty|aruna)/i.test(pw)) return 'That password is too easy to guess.'
  return ''
}

export async function adminSignOut() {
  await call('code', { body: { action: 'signout' } }).catch(() => {})
  if (hasSupabase) await supabase().auth.signOut().catch(() => {})
}

// ── data ──
export interface AdminOrder {
  id: string
  order_no: string
  status: string
  payment_status: string
  payment_method: 'online' | 'cod' | string
  customer: { name: string; email: string; phone: string }
  address: { line1: string; line2?: string; city: string; state: string; pin: string }
  items: { slug?: string; name: string; qty: number; price: number; technique?: string; size?: string; image?: string }[]
  subtotal: number
  shipping: number
  discount?: number
  coupon?: string
  total: number
  refunded_amount?: number
  razorpay_order_id?: string
  razorpay_payment_id?: string
  payment_attempts?: number
  last_payment_error?: string
  courier?: string
  tracking_no?: string
  awb?: string
  tracking_url?: string
  shiprocket_order_id?: string
  shiprocket_shipment_id?: string
  note?: string
  admin_note?: string
  created_at: string
  updated_at?: string
}

export interface OrderEvent { id: number; status: string; note: string | null; created_at: string }
export interface Refund { id: string; amount: number; status: 'pending' | 'processed' | 'failed'; reason?: string; created_at: string }
export interface OrderInfo {
  order: AdminOrder
  events: OrderEvent[]
  refunds: Refund[]
  refundable: number
  emails: boolean
  shiprocket: boolean
  payments: boolean
}
export interface CustomRequest {
  id: string; name: string; email: string; phone?: string; country?: string
  technique?: string; shape?: string; width?: string; length?: string; unit?: string
  quantity?: string; material?: string; project?: string; colours?: string; idea?: string
  handled: boolean; created_at: string
}
export interface AdminProduct extends Product { updatedAt?: string }

export const admin = {
  orders: () => call<{ orders: AdminOrder[] }>('orders').then((r) => r.orders),
  info: (orderId: string) => call<OrderInfo & { ok: boolean }>('order', { body: { action: 'info', orderId } }),
  action: <T = { ok: boolean; message?: string }>(orderId: string, action: string, extra: Record<string, unknown> = {}) =>
    call<T & { message?: string }>('order', { body: { orderId, action, ...extra } }),
  products: () => call<{ products: AdminProduct[] }>('products').then((r) => r.products),
  saveProduct: (p: Partial<AdminProduct> & { isNew?: boolean; removedImages?: string[] }) => call<{ ok: boolean; slug: string; message: string }>('products', { body: p }),
  deleteProduct: (slug: string) => call<{ ok: boolean; message: string }>('products', { body: { action: 'delete', slug } }),
  uploadImage,
  requests: () => call<{ orders: CustomRequest[] }>('custom-orders').then((r) => r.orders),
  markRequest: (id: string, handled: boolean) => call('custom-orders', { body: { id, handled } }),
}

export interface StoreConfig { ready: boolean; onlinePayments: boolean; razorpayMode: string; cod: boolean; shiprocket: boolean; emails: boolean; freeShippingAbove: number; flatShipping: number }
export const storeConfig = () => fetch(`${BASE}/api/store/config`).then((r) => r.json() as Promise<StoreConfig>)

// ── formatting ──
export const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`
export const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

// ── product photos ──
// Photos are resized in the browser (max 2000 px, WebP) and uploaded straight to Supabase
// Storage through a one-time signed slot from /api/admin/products — only a verified admin gets one.
const MAX_SIDE = 2000

async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * k)
    canvas.height = Math.round(bmp.height * k)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.86))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

async function uploadImage(slug: string, file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) throw new Error(`${file.name}: use a JPG, PNG, WebP or AVIF photo.`)
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} is larger than 25 MB.`)
  const blob = await shrink(file)
  const type = blob.type || file.type
  const slot = await call<{ path: string; token: string; bucket: string; publicUrl: string }>('products', { body: { action: 'upload-url', slug, contentType: type } })
  const { error } = await supabase().storage.from(slot.bucket).uploadToSignedUrl(slot.path, slot.token, blob, { contentType: type, cacheControl: '31536000' })
  if (error) throw new Error(`${file.name}: upload failed (${error.message}).`)
  return slot.publicUrl
}
