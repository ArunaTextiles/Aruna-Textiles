// Admin API.
//   POST /api/admin/code  { action: 'status' | 'send' | 'verify' | 'signout', code }
//        Sign-in step 2: a 6-digit code emailed via Brevo (server/src/adminCode.js).
//   POST /api/admin/code  { action: 'forgot', email } · { action: 'reset', email, code, password }
//        Forgot password: emailed reset code, then a new password (no session needed).
// Every other route needs a VERIFIED admin session: a Supabase session of a user listed in
// public.admins whose session also passed the emailed-code step (valid 12 hours).
//   GET  /api/admin/orders           — latest 200 orders
//   GET  /api/admin/custom-orders    — latest 200 custom rug requests
//   GET  /api/admin/products         — every product (drafts too)
//   POST /api/admin/products         — create / update a product (merges; removed photos are deleted)
//   POST /api/admin/products { action:'upload-url', slug, contentType } — signed photo upload slot
//   POST /api/admin/products { action:'delete', slug } — delete a product + its uploaded photos
//   POST /api/admin/custom-orders { id, handled } — mark a custom request handled
//   POST /api/admin/order  { action, orderId, ... }
//        action: status | refund | info | reconcile | note | email
//                create | couriers | awb | pickup | label | cancel-shipment | track | shiprocket-retry-login
import { confirmPayment, pushToShiprocket } from '../../server/src/checkout.js'
import { mailLive, paymentsLive, serverReady, shiprocketLive } from '../../server/src/config.js'
import { notify } from '../../server/src/email.js'
import { CodeError, adminStatus, endSession, forgotPassword, resetPassword, sendCode, verifiedAdmin, verifyCode } from '../../server/src/adminCode.js'
import { insert, remove, select, update } from '../../server/src/db.js'
import { deleteImages, listProductFiles, signedUpload } from '../../server/src/storage.js'
import { json, lastSegment, notReady, readJson } from '../../server/src/http.js'
import { changeStatus, reconcilePayment, refundOrder, refundable, syncTracking } from '../../server/src/orders.js'
import { assignAwb, cancelShipment, courierOptions, getLabel, requestPickup, resetLogin, trackingUrl } from '../../server/src/shiprocket.js'

const NOT_SET_UP = 'Shiprocket is not set up (SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD, SHIPROCKET_PICKUP_PINCODE).'

const mapOrder = (o) => ({
  ...o,
  orderNo: o.order_no,
  paymentStatus: o.payment_status,
  paymentMethod: o.payment_method,
  trackingNo: o.tracking_no,
  createdAt: o.created_at,
})

// Admin sees the real error message (Shiprocket / Razorpay reasons), not a generic 500.
const guard = (fn) => async (request) => {
  if (!serverReady()) return notReady()
  const route = lastSegment(request)
  if (route === 'code') return codeRoute(request)
  const admin = await verifiedAdmin(request)
  if (!admin) return json({ error: 'Admins only — sign in to the admin dashboard and enter the emailed code.' }, 403)
  try {
    return await fn(request, route, admin)
  } catch (e) {
    console.error('[admin]', request.url, e)
    return json({ error: e?.message || 'Admin action failed' }, e?.status && e.status < 600 ? e.status : 400)
  }
}

async function codeRoute(request) {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405)
  const { action, code, email, password } = await readJson(request)
  try {
    if (action === 'status') return json(await adminStatus(request))
    if (action === 'send') return json(await sendCode(request))
    if (action === 'verify') return json(await verifyCode(request, code))
    if (action === 'signout') return json(await endSession(request))
    if (action === 'forgot') return json(await forgotPassword(email))
    if (action === 'reset') return json(await resetPassword(email, code, password))
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    // only our own sign-in messages reach the browser — never raw database / auth errors
    if (e instanceof CodeError) return json({ error: e.message }, e.status || 400)
    console.error('[admin code]', e)
    return json({ error: 'Could not complete the sign-in step. Please try again.' }, 500)
  }
}

export const GET = guard(async (_request, route) => {
  if (route === 'orders') {
    const rows = await select('orders?select=*&order=created_at.desc&limit=200')
    return json({ orders: rows.map(mapOrder) })
  }
  if (route === 'custom-orders') return json({ orders: await select('custom_orders?select=*&order=created_at.desc&limit=200') })
  if (route === 'products') {
    const rows = await select('products?select=id,slug,status,data,updated_at&order=updated_at.desc')
    return json({ products: rows.map((r) => ({ ...r.data, id: r.id, slug: r.slug, published: r.status === 'published', updatedAt: r.updated_at })) })
  }
  return json({ error: 'Unknown admin route' }, 404)
})

export const POST = guard(async (request, route, admin) => {
  const b = await readJson(request)

  if (route === 'products' && b.action === 'upload-url') {
    // one-time signed slot; the browser uploads the photo straight to Supabase Storage
    return json({ ok: true, ...(await signedUpload(b.slug, b.contentType)) })
  }
  if (route === 'products' && b.action === 'delete') {
    const slug = String(b.slug || '')
    const row = (await select(`products?slug=eq.${encodeURIComponent(slug)}&select=id,data&limit=1`))[0]
    if (!row) return json({ error: 'Product not found.' }, 404)
    await remove('products', `slug=eq.${encodeURIComponent(slug)}`)
    // its uploaded photos go too (original site images are never touched); past orders keep
    // their own copy of the name, price and photo, so order history is unaffected
    const urls = [row.data?.image, ...(row.data?.gallery || []), ...(await listProductFiles(slug))]
    const removed = await deleteImages(urls)
    return json({ ok: true, message: `“${row.data?.name || slug}” deleted${removed ? ` with ${removed} photo${removed === 1 ? '' : 's'}` : ''}.` })
  }

  if (route === 'products') {
    // create or update — merges into the stored product so fields this form doesn't
    // edit (sizes, colours, tags, …) are kept
    const slug = String(b.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
    if (!slug || !String(b.name || '').trim()) return json({ error: 'Name and URL slug are required.' }, 400)
    const price = Number(b.price)
    if (!(price > 0)) return json({ error: 'Enter a price above ₹0.' }, 400)
    const existing = (await select(`products?slug=eq.${encodeURIComponent(slug)}&select=id,data&limit=1`))[0]
    if (b.isNew && existing) return json({ error: `A product with the slug “${slug}” already exists.` }, 409)
    const str = (v) => (v == null ? undefined : String(v).trim())
    const data = {
      ...(existing?.data || {}),
      name: str(b.name),
      technique: b.technique || existing?.data?.technique || 'Handtufted',
      category: str(b.category) || undefined,
      price,
      comparePrice: Number(b.comparePrice) > price ? Number(b.comparePrice) : undefined,
      image: str(b.image) || '',
      gallery: Array.isArray(b.gallery) ? b.gallery.map(String).filter(Boolean) : existing?.data?.gallery || [],
      stock: Math.max(0, Math.floor(Number(b.stock ?? 0))),
      blurb: str(b.blurb) || '',
      description: str(b.description) || '',
      featured: !!b.featured,
      tags: Array.isArray(b.tags) ? b.tags : existing?.data?.tags,
      published: b.published !== false,
    }
    const status = b.published === false ? 'draft' : 'published'
    if (!data.image) return json({ error: 'Add at least one photo.' }, 400)
    await insert('products', { id: existing?.id || `p-${slug}`, slug, status, data, updated_at: new Date().toISOString() }, { upsert: true })
    // photos removed in the editor are deleted from storage once the save has succeeded
    const kept = new Set([data.image, ...(data.gallery || [])])
    const dropped = [existing?.data?.image, ...(existing?.data?.gallery || []), ...(Array.isArray(b.removedImages) ? b.removedImages : [])].filter((u) => u && !kept.has(u))
    if (dropped.length) await deleteImages(dropped).catch(() => 0)
    return json({ ok: true, slug, message: existing ? 'Product saved' : 'Product created' })
  }

  if (route === 'custom-orders') {
    await update('custom_orders', `id=eq.${encodeURIComponent(b.id)}`, { handled: !!b.handled })
    return json({ ok: true })
  }

  if (route !== 'order') return json({ error: 'Unknown admin route' }, 404)
  const { action, orderId } = b
  const actor = admin.email || 'admin'

  if (action === 'status') {
    await changeStatus(orderId, b.status, { note: b.note, courier: b.courier, trackingNo: b.trackingNo, actor })
    return json({ ok: true })
  }
  if (action === 'refund') return json({ ok: true, ...(await refundOrder(orderId, { amount: b.amount, reason: b.reason || '', actor })) })
  if (action === 'reconcile') return json({ ok: true, ...(await reconcilePayment(orderId, confirmPayment)) })
  if (action === 'info') {
    const o = (await select(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`))[0]
    if (!o) return json({ error: 'Order not found' }, 404)
    const [refunds, events] = await Promise.all([
      select(`refunds?order_id=eq.${o.id}&select=*&order=created_at.desc`).catch(() => []),
      select(`order_events?order_id=eq.${o.id}&select=id,status,note,created_at&order=created_at.desc`).catch(() => []),
    ])
    return json({ ok: true, order: mapOrder(o), refunds, events, refundable: await refundable(o), emails: mailLive(), shiprocket: shiprocketLive(), payments: paymentsLive() })
  }
  if (action === 'note') {
    await update('orders', `id=eq.${encodeURIComponent(orderId)}`, { admin_note: String(b.note || '').slice(0, 2000) })
    return json({ ok: true, message: 'Note saved' })
  }
  if (action === 'email') {
    const kinds = ['confirmed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']
    if (!kinds.includes(b.kind)) return json({ error: 'Pick an email to send.' }, 400)
    if (!mailLive()) return json({ error: 'Emails are off — set BREVO_API_KEY and MAIL_FROM_EMAIL in Vercel.' }, 400)
    const o = (await select(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`))[0]
    if (!o) return json({ error: 'Order not found' }, 404)
    await notify(b.kind, o)
    return json({ ok: true, message: `Email sent to ${o.customer?.email || 'the customer'}` })
  }

  // ── Shiprocket actions ──
  const shipActions = ['create', 'couriers', 'awb', 'pickup', 'label', 'cancel-shipment', 'track', 'shiprocket-retry-login']
  if (!shipActions.includes(action)) return json({ error: 'Unknown action' }, 400)
  if (!shiprocketLive()) return json({ error: NOT_SET_UP }, 400)

  if (action === 'shiprocket-retry-login') {
    await resetLogin()
    return json({ ok: true, message: 'Shiprocket login works again.' })
  }
  if (action === 'track') return json({ ok: true, ...(await syncTracking(orderId)) })

  const o = (await select(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`))[0]
  if (!o) return json({ error: 'Order not found' }, 404)
  if (action === 'create') {
    const r = await pushToShiprocket(o.id)
    if (r.error) return json({ error: r.error }, 400)
    return json({ ok: true, message: r.skipped ? 'Already in Shiprocket' : 'Sent to Shiprocket' })
  }
  if (!o.shiprocket_order_id) return json({ error: 'Send the order to Shiprocket first.' }, 400)
  if (action === 'couriers') return json({ ok: true, couriers: await courierOptions(o.shiprocket_order_id) })
  if (action === 'awb') {
    const r = await assignAwb(o.shiprocket_shipment_id, b.courierId)
    await update('orders', `id=eq.${o.id}`, { awb: r.awb, tracking_no: r.awb, tracking_url: trackingUrl(r.awb), courier: r.courier })
    return json({ ok: true, message: `AWB ${r.awb} assigned (${r.courier || 'courier'})` })
  }
  if (action === 'pickup') {
    const r = await requestPickup(o.shiprocket_shipment_id)
    return json({ ok: true, message: r.scheduled ? `Pickup scheduled for ${r.scheduled}` : 'Pickup requested' })
  }
  if (action === 'label') return json({ ok: true, url: await getLabel(o.shiprocket_shipment_id) })
  // cancel-shipment
  await cancelShipment(o.shiprocket_order_id)
  return json({ ok: true, message: 'Shipment cancelled in Shiprocket' })
})
