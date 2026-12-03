// Shiprocket API (https://apidocs.shiprocket.in). Ported from the Kridhya
// reference so Aruna's order flow, live rates and tracking match it.
//
// Auth model: log in with a Shiprocket API user (email + password). The token
// lasts 10 days and is cached in the database (public.integration_state) so
// every serverless instance re-uses it — logging in on every request is what
// gets an account blocked. After a rejected login, no further login is
// attempted for 30 minutes so a wrong password can never lock the account
// through retries.
import { config, serverReady, shiprocketLive } from './config.js'
import { clearState, getState, setState } from './db.js'

const BASE = 'https://apiv2.shiprocket.in/v1/external'
const TOKEN_KEY = 'shiprocket_token'
const BLOCK_KEY = 'shiprocket_login_block'
let token = null // { value, expires } — per-instance copy of the shared token

async function getToken() {
  if (token && token.expires > Date.now()) return token.value
  const db = serverReady()
  if (db) {
    const saved = await getState(TOKEN_KEY).catch(() => null)
    if (saved?.value && saved.expires > Date.now()) return (token = saved).value
    const block = await getState(BLOCK_KEY).catch(() => null)
    if (block?.until > Date.now()) {
      const mins = Math.ceil((block.until - Date.now()) / 60000)
      throw new Error(`Shiprocket login paused for ${mins} min after a rejected login (${block.reason}). Check SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD - they must be a Shiprocket API user.`)
    }
  }
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: config.shiprocket.email, password: config.shiprocket.password }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.token) {
    const reason = `${res.status}: ${data.message || 'login rejected'}`
    if (db && [400, 401, 403, 422, 429].includes(res.status)) {
      const wait = /block/i.test(data.message || '') || res.status === 429 ? 60 : 30
      await setState(BLOCK_KEY, { until: Date.now() + wait * 60000, reason }).catch(() => {})
    }
    throw new Error(`Shiprocket login failed (${reason}). Use a Shiprocket API user's email and password.`)
  }
  token = { value: data.token, expires: Date.now() + 9 * 24 * 3600_000 }
  if (db) {
    await setState(TOKEN_KEY, token).catch(() => {})
    await clearState(BLOCK_KEY).catch(() => {})
  }
  return token.value
}

// Admin: try the login again now (right after fixing the password in Vercel).
export async function resetLogin() {
  token = null
  if (serverReady()) {
    await clearState(BLOCK_KEY).catch(() => {})
    await clearState(TOKEN_KEY).catch(() => {})
  }
  await getToken()
  return true
}

async function call(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken()}`, ...init.headers } })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) {
    token = null
    if (serverReady()) await clearState(TOKEN_KEY).catch(() => {})
  }
  return { ok: res.ok, status: res.status, data }
}

const errorText = (data, status) => {
  if (data?.errors && typeof data.errors === 'object' && !Array.isArray(data.errors))
    return Object.entries(data.errors).map(([k, v]) => `${k}: ${[].concat(v).join(', ')}`).join('; ')
  if (Array.isArray(data?.errors)) return data.errors.join('; ')
  return data?.message || `Shiprocket error ${status}`
}

// ── pickup address ──
// Shiprocket needs the exact nickname of a pickup address saved in the account
// (Settings > Pickup Addresses). Read the real list once per instance and choose:
// the configured nickname (any case) → the address with SHIPROCKET_PICKUP_PINCODE →
// the primary address → the first active one.
let pickupCache = null // { at, list }
export async function pickupLocations() {
  if (pickupCache && Date.now() - pickupCache.at < 30 * 60_000) return pickupCache.list
  const { ok, status, data } = await call('/settings/company/pickup')
  if (!ok) throw new Error(errorText(data, status))
  const list = (data?.data?.shipping_address || []).map((a) => ({
    name: a.pickup_location,
    pin: String(a.pin_code || ''),
    city: a.city,
    primary: Number(a.is_primary_location) === 1,
    active: a.status === undefined || Number(a.status) !== 0,
  }))
  pickupCache = { at: Date.now(), list }
  return list
}
export async function resolvePickup() {
  const list = (await pickupLocations()).filter((a) => a.active)
  if (!list.length) throw new Error('No pickup address found in Shiprocket - add one under Settings > Pickup Addresses.')
  const want = (config.shiprocket.pickupLocation || '').trim().toLowerCase()
  return (
    list.find((a) => a.name?.trim().toLowerCase() === want) ||
    list.find((a) => config.shiprocket.pickupPincode && a.pin === config.shiprocket.pickupPincode) ||
    list.find((a) => a.primary) ||
    list[0]
  )
}

export const parcelWeight = (units) => Math.max(0.1, Math.round(units * config.shiprocket.weightPerItemKg * 100) / 100)

/**
 * Live courier rate for a delivery PIN code.
 * Returns { available, charge, courier, etd, days, codAvailable } or null if
 * Shiprocket isn't set up / unreachable.
 */
export async function liveRate({ pincode, units, orderValue, cod = false }) {
  if (!shiprocketLive()) return null
  const params = new URLSearchParams({
    pickup_postcode: (await resolvePickup().catch(() => null))?.pin || config.shiprocket.pickupPincode,
    delivery_postcode: pincode,
    weight: String(parcelWeight(units)),
    length: String(config.shiprocket.box.length),
    breadth: String(config.shiprocket.box.breadth),
    height: String(config.shiprocket.box.height),
    cod: cod ? '1' : '0',
    declared_value: String(Math.ceil(orderValue)),
  })
  const { ok, data } = await call(`/courier/serviceability/?${params}`)
  if (!ok) return null
  const couriers = data?.data?.available_courier_companies || []
  if (!couriers.length) return { available: false }
  const recId = data?.data?.recommended_courier_company_id
  const pick = couriers.find((c) => c.courier_company_id === recId) || couriers.find((c) => c.is_recommended === 1)
    || [...couriers].sort((a, b) => (a.freight_charge ?? a.rate ?? 1e9) - (b.freight_charge ?? b.rate ?? 1e9))[0]
  return {
    available: true,
    charge: Math.ceil(Number(pick.freight_charge ?? pick.rate ?? 0) + (cod ? Number(pick.cod_charges || 0) : 0)),
    courier: pick.courier_name || 'Standard delivery',
    etd: pick.etd || null,
    days: pick.estimated_delivery_days ? Number(pick.estimated_delivery_days) : null,
    codAvailable: couriers.some((c) => Number(c.cod) === 1),
  }
}

const splitName = (full) => {
  const parts = String(full || '').trim().split(/\s+/)
  return { first: parts[0] || 'Customer', last: parts.slice(1).join(' ') || '.' }
}

/** Create the order in Shiprocket (appears under Orders > New there). */
// secure shipment: the declared value (and so the COD amount the courier collects) must
// equal the order total — checked before anything is sent to Shiprocket
export function shipmentValue(order) {
  const subTotal = (order.items || []).reduce((n, i) => n + Number(i.price) * Number(i.qty), 0)
  const shipping = Number(order.shipping || 0)
  const discount = Number(order.discount || 0)
  const declared = subTotal + shipping - discount
  if (Math.round(declared) !== Math.round(Number(order.total))) {
    throw new Error(`order value check failed (items ₹${subTotal} + shipping ₹${shipping} − discount ₹${discount} ≠ total ₹${order.total}) — not sent`)
  }
  return { subTotal, shipping, discount }
}

export async function createShipment(order) {
  const value = shipmentValue(order)
  const { first, last } = splitName(order.customer?.name)
  const a = order.address || {}
  const units = (order.items || []).reduce((n, i) => n + Number(i.qty || 0), 0)
  const body = {
    order_id: order.order_no,
    order_date: new Date(order.created_at).toISOString().replace('T', ' ').slice(0, 16),
    pickup_location: (await resolvePickup()).name,
    billing_customer_name: first,
    billing_last_name: last,
    billing_address: a.line1,
    billing_address_2: a.line2 || '',
    billing_city: a.city,
    billing_pincode: a.pin,
    billing_state: a.state,
    billing_country: 'India',
    billing_email: order.customer?.email,
    billing_phone: String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
    shipping_is_billing: true,
    order_items: (order.items || []).map((i) => ({
      name: `${i.name} (${i.technique || 'Aruna'})`,
      sku: i.slug,
      units: i.qty,
      selling_price: i.price,
      discount: 0,
      tax: 0,
      hsn: 5702, // carpets & rugs
    })),
    payment_method: order.payment_method === 'cod' ? 'COD' : 'Prepaid',
    // Shiprocket's order value = sub_total + shipping_charges − total_discount, which must equal
    // our order total — for COD that is exactly what the courier collects. (Before, the full
    // total was sent as sub_total AND shipping was added on top, over-collecting on COD.)
    sub_total: value.subTotal,
    shipping_charges: value.shipping,
    total_discount: value.discount,
    length: config.shiprocket.box.length,
    breadth: config.shiprocket.box.breadth,
    height: config.shiprocket.box.height,
    weight: parcelWeight(units),
  }
  const { ok, status, data } = await call('/orders/create/adhoc', { method: 'POST', body: JSON.stringify(body) })
  // Shiprocket can answer 200 with validation errors and no order_id
  if (!ok || !data?.order_id) {
    let msg = errorText(data, status)
    if (/pickup location/i.test(msg)) {
      pickupCache = null
      const names = (await pickupLocations().catch(() => [])).map((x) => `"${x.name}" (${x.pin})`).join(', ')
      msg += names ? `. Your Shiprocket pickup addresses: ${names} - set SHIPROCKET_PICKUP_LOCATION to one of these names.` : ''
    }
    throw new Error(msg)
  }
  return { shiprocketOrderId: String(data.order_id), shipmentId: data.shipment_id ? String(data.shipment_id) : null, awb: data.awb_code || null, courier: data.courier_name || null }
}

/** Assign a courier and get the AWB (tracking number). Uses Shiprocket's recommended courier unless one is given. */
export async function assignAwb(shipmentId, courierId) {
  const { ok, status, data } = await call('/courier/assign/awb', { method: 'POST', body: JSON.stringify({ shipment_id: shipmentId, ...(courierId ? { courier_id: courierId } : {}) }) })
  const r = data?.response?.data
  if (!ok || !r?.awb_code) throw new Error(errorText(data?.response?.data?.awb_assign_error ? { message: data.response.data.awb_assign_error } : data, status))
  return { awb: r.awb_code, courier: r.courier_name || null }
}

export async function requestPickup(shipmentId) {
  const { ok, status, data } = await call('/courier/generate/pickup', { method: 'POST', body: JSON.stringify({ shipment_id: [Number(shipmentId)] }) })
  if (!ok) throw new Error(errorText(data, status))
  return { scheduled: data?.response?.pickup_scheduled_date || null, message: data?.response?.data || 'Pickup requested' }
}

export async function getLabel(shipmentId) {
  const { ok, status, data } = await call('/courier/generate/label', { method: 'POST', body: JSON.stringify({ shipment_id: [Number(shipmentId)] }) })
  const url = data?.label_url || data?.response?.label_url
  if (!ok || !url) throw new Error(errorText(data, status))
  return url
}

export async function cancelShipment(shiprocketOrderId) {
  const { ok, data } = await call('/orders/cancel', { method: 'POST', body: JSON.stringify({ ids: [Number(shiprocketOrderId)] }) })
  if (!ok) throw new Error(errorText(data, ok ? 500 : 0))
  return true
}

/** Couriers available for an order already in Shiprocket, cheapest first (for the admin to choose). */
export async function courierOptions(shiprocketOrderId) {
  const { ok, status, data } = await call(`/courier/serviceability/?order_id=${encodeURIComponent(shiprocketOrderId)}`)
  if (!ok) throw new Error(errorText(data, status))
  const rec = data?.data?.recommended_courier_company_id
  return (data?.data?.available_courier_companies || [])
    .map((c) => ({ id: c.courier_company_id, name: c.courier_name, rate: Math.ceil(Number(c.freight_charge ?? c.rate ?? 0)), etd: c.etd || null, days: c.estimated_delivery_days ? Number(c.estimated_delivery_days) : null, recommended: c.courier_company_id === rec }))
    .sort((a, b) => a.rate - b.rate)
}

/** Latest courier status for an AWB (used when the webhook is not set up, and by the daily cron). */
export async function trackAwb(awb) {
  const { ok, status, data } = await call(`/courier/track/awb/${encodeURIComponent(awb)}`)
  if (!ok) throw new Error(errorText(data, status))
  const t = data?.tracking_data || {}
  const track = (t.shipment_track || [])[0] || {}
  const last = (t.shipment_track_activities || [])[0] || {}
  return { status: String(track.current_status || last['sr-status-label'] || last.activity || '').trim(), location: last.location || null, etd: t.etd || track.edd || null, url: t.track_url || null }
}

export const trackingUrl = (awb) => (awb ? `https://shiprocket.co/tracking/${awb}` : null)

// Shiprocket status (webhook `current_status`) -> our order stage
export const STATUS_MAP = {
  'awb assigned': 'packed',
  'label generated': 'packed',
  'pickup scheduled': 'packed',
  'pickup generated': 'packed',
  'out for pickup': 'packed',
  'pickup queued': 'packed',
  'picked up': 'shipped',
  shipped: 'shipped',
  'in transit': 'shipped',
  'reached at destination hub': 'shipped',
  'out for delivery': 'out_for_delivery',
  delivered: 'delivered',
  'rto initiated': 'returned',
  rto: 'returned',
  'rto delivered': 'returned',
  canceled: 'cancelled',
  cancelled: 'cancelled',
  'shipment cancelled': 'cancelled',
}
