// Admin API — requires a Supabase session JWT of a user listed in public.admins.
//   GET  /api/admin/orders           — latest 200 orders
//   GET  /api/admin/custom-orders    — latest 200 custom rug requests
//   POST /api/admin/products         — create / update a product
//   POST /api/admin/order  { action, orderId, ... }
//        action: status | refund | info | reconcile
//                create | couriers | awb | pickup | label | cancel-shipment | track | shiprocket-retry-login
import { confirmPayment, pushToShiprocket } from '../../server/src/checkout.js'
import { mailLive, serverReady, shiprocketLive } from '../../server/src/config.js'
import { insert, requireAdmin, select, update } from '../../server/src/db.js'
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
  if (!(await requireAdmin(request).catch(() => false)))
    return json({ error: 'Admins only — sign in with a Supabase account listed in public.admins.' }, 403)
  try {
    return await fn(request, lastSegment(request))
  } catch (e) {
    console.error('[admin]', request.url, e)
    return json({ error: e?.message || 'Admin action failed' }, e?.status && e.status < 600 ? e.status : 400)
  }
}

export const GET = guard(async (_request, route) => {
  if (route === 'orders') {
    const rows = await select('orders?select=*&order=created_at.desc&limit=200')
    return json({ orders: rows.map(mapOrder) })
  }
  if (route === 'custom-orders') return json({ orders: await select('custom_orders?select=*&order=created_at.desc&limit=200') })
  return json({ error: 'Unknown admin route' }, 404)
})

export const POST = guard(async (request, route) => {
  const b = await readJson(request)

  if (route === 'products') {
    if (!b.slug || !b.name || b.price == null) return json({ error: 'slug, name and price are required' }, 400)
    const data = {
      name: b.name, technique: b.technique || 'Handtufted', price: Number(b.price),
      image: b.image || '', gallery: b.gallery || [], stock: Number(b.stock ?? 1),
      blurb: b.blurb || '', description: b.description || '', published: b.published !== false,
    }
    await insert('products', { id: b.id || b.slug, slug: b.slug, status: b.published === false ? 'draft' : 'published', data }, { upsert: true })
    return json({ ok: true, slug: b.slug })
  }

  if (route !== 'order') return json({ error: 'Unknown admin route' }, 404)
  const { action, orderId } = b
  const actor = request.headers.get('x-admin-email') || 'admin'

  if (action === 'status') {
    await changeStatus(orderId, b.status, { note: b.note, courier: b.courier, trackingNo: b.trackingNo, actor })
    return json({ ok: true })
  }
  if (action === 'refund') return json({ ok: true, ...(await refundOrder(orderId, { amount: b.amount, reason: b.reason || '', actor })) })
  if (action === 'reconcile') return json({ ok: true, ...(await reconcilePayment(orderId, confirmPayment)) })
  if (action === 'info') {
    const o = (await select(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`))[0]
    const refunds = o ? await select(`refunds?order_id=eq.${o.id}&select=*&order=created_at.desc`) : []
    return json({ ok: true, refunds, refundable: o ? await refundable(o) : 0, emails: mailLive(), shiprocket: shiprocketLive() })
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
