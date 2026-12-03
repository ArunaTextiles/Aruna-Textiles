// Checkout + order business logic. Runs on the server: prices and stock come from the database
// (never from the browser), shipping is computed here, and Razorpay orders are created server-side.
import { config, paymentsLive, shiprocketLive } from './config.js'
import { addEvent, getOrder, insert, rpc, select, update } from './db.js'
import { capturePayment, createRazorpayOrder, fetchPayment, verifyCheckoutSignature } from './razorpay.js'
import { assignAwb, createShipment, liveRate, requestPickup, trackingUrl } from './shiprocket.js'
import { notify, sendEmail } from './email.js'
import { changeStatus } from './orders.js'

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

const cleanItems = (items) =>
  (Array.isArray(items) ? items : [])
    .slice(0, 50)
    .map((i) => ({
      slug: String(i.slug || i.productSlug || ''),
      size: i.size ? String(i.size) : undefined,
      qty: Math.max(1, Math.min(50, parseInt(i.qty, 10) || 1)),
    }))
    .filter((i) => i.slug)

/** Subtotal from database prices (never from the browser). */
async function priceBag(items) {
  const slugs = [...new Set(items.map((i) => i.slug))]
  if (!slugs.length) throw new UserError('Your bag is empty.')
  const rows = await select(`products?select=slug,data&slug=in.(${slugs.map((s) => `"${s.replace(/"/g, '')}"`).join(',')})`)
  const bySlug = Object.fromEntries(rows.map((r) => [r.slug, r.data]))
  let subtotal = 0
  let units = 0
  for (const i of items) {
    const p = bySlug[i.slug]
    if (!p) throw new UserError('An item in your bag is no longer available. Please remove it and try again.')
    subtotal += i.qty * Number(p.price || 0)
    units += i.qty
  }
  return { subtotal, units }
}

/**
 * Shipping quote for the bag + PIN code. Live Shiprocket rate when configured,
 * otherwise the flat fee. Also reports whether COD is actually available.
 */
export async function quote({ items, pincode, payment = 'online' }) {
  const bag = cleanItems(items)
  if (!/^\d{6}$/.test(String(pincode || ''))) throw new UserError('Enter a valid 6-digit PIN code.')
  const { subtotal, units } = await priceBag(bag)
  const s = config.shipping
  const cod = payment === 'cod'

  let rate = null
  try {
    rate = await liveRate({ pincode: String(pincode), units, orderValue: subtotal, cod })
  } catch (e) {
    console.warn('[shipping] live rate failed, using flat fee:', e.message)
  }
  if (rate && rate.available === false) {
    return { serviceable: false, subtotal, message: 'Sorry, we can’t deliver to this PIN code yet. Message us on WhatsApp and we’ll help.' }
  }
  const courierCharge = rate ? rate.charge : s.flatFee
  const free = s.freeAbove > 0 && subtotal >= s.freeAbove
  const codAllowed = s.codEnabled && (s.codMax <= 0 || subtotal <= s.codMax) && (rate ? rate.codAvailable : true)
  const shipping = (free ? 0 : courierCharge) + (cod && codAllowed ? s.codFee : 0)
  return {
    serviceable: true,
    subtotal,
    units,
    shipping,
    total: subtotal + shipping,
    free,
    courier: rate?.courier || null,
    etd: rate?.etd || null,
    days: rate?.days || null,
    source: rate ? 'shiprocket' : 'flat',
    codAvailable: codAllowed,
    codFee: s.codFee,
    onlineAvailable: paymentsLive(),
  }
}

/** Resolve a storefront coupon to a ₹ discount for a given subtotal (server-authoritative). */
export function resolveCoupon(code, subtotal) {
  const c = (config.coupons || []).find((x) => x.code === String(code || '').toUpperCase().trim())
  if (!c || (c.minOrder > 0 && subtotal < c.minOrder)) return { code: null, discount: 0 }
  const discount = c.kind === 'percent' ? Math.round((subtotal * c.value) / 100) : c.value
  return { code: c.code, discount: Math.min(discount, subtotal) }
}

/** Create the order. Online: also creates the Razorpay order for the payment window. */
export async function createCheckout(body, user = null) {
  const payment = body.payment === 'cod' ? 'cod' : 'online'
  if (payment === 'online' && !paymentsLive()) {
    throw new UserError('Online payment is not configured. Please choose Cash on Delivery.')
  }
  const items = cleanItems(body.items)
  const address = {
    line1: String(body.address?.line1 || '').trim(),
    line2: String(body.address?.line2 || '').trim(),
    city: String(body.address?.city || '').trim(),
    state: String(body.address?.state || '').trim(),
    pin: String(body.address?.pin || '').trim(),
  }

  await rpc('expire_unpaid_orders', { p_minutes: config.unpaidHoldMinutes }).catch(() => {})
  const q = await quote({ items, pincode: address.pin, payment })
  if (!q.serviceable) throw new UserError(q.message)
  if (payment === 'cod' && !q.codAvailable) throw new UserError('Cash on Delivery isn’t available for this order or PIN code. Please pay online.')
  const { code: coupon, discount } = resolveCoupon(body.coupon, q.subtotal)

  // Server-side order creation: prices from the DB, stock decremented atomically.
  const order = await rpc('create_order', {
    p: {
      customer: {
        name: String(body.customer?.name || ''),
        email: String(body.customer?.email || ''),
        phone: String(body.customer?.phone || ''),
      },
      address,
      items,
      note: String(body.note || ''),
      payment,
      shipping: q.shipping,
      discount,
      coupon,
    },
  }).catch((e) => {
    throw new UserError(e.message || 'Could not create the order.')
  })

  // Link to the signed-in customer (My Account > orders)
  if (user?.id) await rpc('attach_order_user', { p_order: order.id, p_user: user.id }).catch(() => {})

  if (payment === 'cod') {
    await notify('confirmed', await getOrder(`id=eq.${order.id}`))
    await autoProcess(order.id)
    return { orderNo: order.order_no, total: order.total, discount: order.discount || 0, coupon: order.coupon || null, payment }
  }

  try {
    const rz = await createRazorpayOrder({ amountRupees: order.total, receipt: order.order_no, notes: { order_no: order.order_no } })
    await update('orders', `id=eq.${order.id}`, { razorpay_order_id: rz.id })
    return {
      orderNo: order.order_no,
      total: order.total,
      payment,
      razorpayOrder: {
        key: config.razorpay.keyId,
        orderId: rz.id,
        amount: rz.amount,
        currency: rz.currency,
        orderNo: order.order_no,
        customer: body.customer,
      },
    }
  } catch (e) {
    await rpc('server_set_order_status', { p_order: order.id, p_status: 'cancelled', p_note: `Could not start payment: ${e.message}` }).catch(() => {})
    throw new UserError('We could not start the payment just now. Please try again in a moment.', 502)
  }
}

/**
 * Confirm an online payment (checkout callback, or the signature-checked webhook which passes
 * verified=true). Nothing is trusted from the browser:
 *   1. the Razorpay Checkout signature must match (HMAC with our key secret),
 *   2. the payment is fetched from Razorpay itself and must belong to OUR Razorpay order,
 *   3. it must be captured (an authorised payment is captured here),
 *   4. the amount + currency must equal the order total exactly (else: held for review, not shipped).
 * Only then is the order marked paid and handed to automatic processing.
 */
export async function confirmPayment({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature }, { verified = false } = {}) {
  if (!orderId || !paymentId) throw new UserError('Missing payment details.')
  if (!verified && !verifyCheckoutSignature(orderId, paymentId, signature)) {
    throw new UserError('We could not verify this payment. If money was deducted, contact us with your order number.')
  }
  const order = await getOrder(`razorpay_order_id=eq.${encodeURIComponent(orderId)}`)
  if (!order) throw new UserError('Order not found for this payment.')

  let pay = await fetchPayment(paymentId)
  if (pay.order_id !== orderId) throw new UserError('This payment does not belong to the order.')
  if (pay.status === 'authorized') pay = await capturePayment(paymentId, pay.amount)
  if (pay.status !== 'captured') throw new UserError(`Payment not completed (status: ${pay.status}).`)

  const expected = Math.round(Number(order.total) * 100)
  if (Number(pay.amount) !== expected || String(pay.currency || 'INR').toUpperCase() !== 'INR') {
    // never mark paid / never ship on a mismatch — flag it for the team
    if (order.payment_status !== 'paid') {
      await addEvent(order.id, order.status, `PAYMENT HELD FOR REVIEW: Razorpay ${paymentId} captured ₹${Number(pay.amount) / 100} ${pay.currency}, order total ₹${order.total}. Not marked paid; refund or adjust from the dashboard.`).catch(() => {})
      await alertTeam(`Payment mismatch on ${order.order_no}`, `Razorpay payment ${paymentId} captured ₹${Number(pay.amount) / 100} ${pay.currency} but the order total is ₹${order.total}. The order was NOT marked paid and will not ship. Check it in the admin dashboard.`)
    }
    throw new UserError('We received your payment but could not confirm it automatically. Our team will check it and contact you shortly.')
  }

  const res = await rpc('mark_order_paid', { p_razorpay_order: orderId, p_payment_id: paymentId, p_amount_paise: Number(pay.amount) })
  if (!res.already && !res.late) {
    // first confirmation only (checkout page + webhook can both arrive): email once, then process
    await notify('confirmed', await getOrder(`id=eq.${res.id}`))
    await autoProcess(res.id)
  }
  return { orderNo: res.order_no, late: !!res.late }
}

/** A failed attempt (Razorpay payment.failed webhook). Order stays open for retry until it expires. */
export async function recordFailure(entity) {
  const before = await getOrder(`razorpay_order_id=eq.${encodeURIComponent(entity.order_id)}`)
  if (!before || before.payment_status !== 'pending') return
  await rpc('record_payment_failure', { p_razorpay_order: entity.order_id, p_payment_id: entity.id, p_error: entity.error_description || entity.error_reason || 'Payment failed' })
  if (before.payment_attempts === 0) await notify('payment_failed', before)
}

/** Retry payment on the customer's own unpaid order (My Account). Reuses the same Razorpay order. */
export async function retryPayment(orderNo, user) {
  if (!user?.id) throw new UserError('Please sign in again.', 401)
  if (!paymentsLive()) throw new UserError('Online payment is not configured.')
  await rpc('expire_unpaid_orders', { p_minutes: config.unpaidHoldMinutes }).catch(() => {})
  const o = await getOrder(`order_no=eq.${encodeURIComponent(orderNo)}&user_id=eq.${user.id}`)
  if (!o) throw new UserError('Order not found.', 404)
  if (o.status !== 'awaiting_payment' || !o.razorpay_order_id) {
    throw new UserError(o.payment_status === 'paid' ? 'This order is already paid.' : 'This order can no longer be paid — it expired. Please place it again.')
  }
  return {
    orderNo: o.order_no,
    total: o.total,
    payment: 'online',
    razorpayOrder: {
      key: config.razorpay.keyId,
      orderId: o.razorpay_order_id,
      amount: o.total * 100,
      currency: 'INR',
      orderNo: o.order_no,
      customer: o.customer,
    },
  }
}

/** Create the shipment in Shiprocket once an order is paid (or COD). Failures are logged on the order, never thrown. */
export async function pushToShiprocket(orderId) {
  if (!shiprocketLive()) return { skipped: true, reason: 'Shiprocket not configured' }
  const o = await getOrder(`id=eq.${orderId}`)
  if (!o || o.shiprocket_order_id || ['awaiting_payment', 'cancelled', 'returned'].includes(o.status)) return { skipped: true }
  const why = shipBlock(o)
  if (why) {
    await addEvent(o.id, o.status, `Not sent to Shiprocket: ${why}`).catch(() => {})
    return { error: why }
  }
  try {
    const sr = await createShipment(o)
    await update('orders', `id=eq.${o.id}`, {
      shiprocket_order_id: sr.shiprocketOrderId,
      shiprocket_shipment_id: sr.shipmentId,
      ...(sr.awb ? { awb: sr.awb, tracking_no: sr.awb, tracking_url: trackingUrl(sr.awb), courier: sr.courier } : {}),
    })
    await addEvent(o.id, o.status, `Sent to Shiprocket (order ${sr.shiprocketOrderId})`)
    // optional automation: courier + AWB, then pickup, straight away
    if (config.shiprocket.autoAwb && sr.shipmentId && !sr.awb) {
      try {
        const a = await assignAwb(sr.shipmentId)
        await update('orders', `id=eq.${o.id}`, { awb: a.awb, tracking_no: a.awb, tracking_url: trackingUrl(a.awb), courier: a.courier })
        await addEvent(o.id, o.status, `Courier assigned automatically: ${a.courier || ''} · AWB ${a.awb}`)
        if (config.shiprocket.autoPickup) {
          const pk = await requestPickup(sr.shipmentId)
          await addEvent(o.id, o.status, `Pickup requested${pk.scheduled ? ` for ${pk.scheduled}` : ''}`)
        }
      } catch (e) {
        await addEvent(o.id, o.status, `Automatic courier assignment failed - assign it from the order page (${e.message})`)
      }
    }
    return sr
  } catch (e) {
    await addEvent(o.id, o.status, `Shiprocket: could not create shipment - ${e.message}`).catch(() => {})
    return { error: e.message }
  }
}

/**
 * Secure-shipment rule: an order may only reach the courier when its payment is settled.
 *  - online: paid (verified with Razorpay) with a payment id, and not already refunded
 *  - COD: Cash on Delivery (the courier collects the exact order total)
 */
export function shipBlock(o) {
  if (o.payment_method === 'cod') return o.payment_status === 'refunded' ? 'the order was refunded' : ''
  if (o.payment_status !== 'paid' || !o.razorpay_payment_id) return 'the online payment is not verified yet'
  return ''
}

/**
 * Automatic order processing — runs after a verified payment or a new COD order (and is
 * retried by the daily cron for anything that got stuck):
 *   New → Confirmed (auto) → sent to Shiprocket → courier + AWB assigned → pickup booked → Packed.
 * Courier scans then move it on (Shipped → Out for delivery → Delivered) via the Shiprocket
 * webhook. Every step is written to the order timeline; a failed step never breaks checkout and
 * can be finished by hand from the dashboard.
 */
export async function autoProcess(orderId) {
  try {
    let o = await getOrder(`id=eq.${orderId}`)
    if (!o || ['awaiting_payment', 'cancelled', 'returned', 'delivered'].includes(o.status)) return { skipped: true }
    if (shipBlock(o)) return { skipped: true, reason: shipBlock(o) }

    const auto = o.payment_method === 'cod' ? config.autoConfirm.cod : config.autoConfirm.online
    if (o.status === 'placed' && auto) {
      await changeStatus(o.id, 'confirmed', { note: o.payment_method === 'cod' ? 'Auto-confirmed — Cash on Delivery order' : 'Auto-confirmed — payment verified with Razorpay' })
      o = await getOrder(`id=eq.${o.id}`)
    }
    if (o.status !== 'confirmed' || !shiprocketLive()) return { status: o.status }

    const r = await pushToShiprocket(o.id)
    if (r?.error || r?.skipped) return { status: o.status, shiprocket: r }
    o = await getOrder(`id=eq.${o.id}`)
    // courier assigned and pickup booked → the parcel is packed and waiting for the courier
    if (o.awb && config.shiprocket.autoPickup && o.status === 'confirmed') {
      await changeStatus(o.id, 'packed', { note: `Packed — courier ${o.courier || ''} assigned automatically (AWB ${o.awb}), ready for pickup` })
    }
    return { status: (await getOrder(`id=eq.${o.id}`))?.status }
  } catch (e) {
    console.error('[autoProcess]', orderId, e.message)
    await addEvent(orderId, 'confirmed', `Automatic processing stopped: ${e.message} — finish it from the dashboard`).catch(() => {})
    return { error: e.message }
  }
}

/** Finish an existing Shiprocket order that has no courier yet (cron / retry). */
export async function finishShipment(orderId) {
  const o = await getOrder(`id=eq.${orderId}`)
  if (!o?.shiprocket_shipment_id || o.awb || shipBlock(o)) return { skipped: true }
  const a = await assignAwb(o.shiprocket_shipment_id)
  await update('orders', `id=eq.${o.id}`, { awb: a.awb, tracking_no: a.awb, tracking_url: trackingUrl(a.awb), courier: a.courier })
  await addEvent(o.id, o.status, `Courier assigned automatically: ${a.courier || ''} · AWB ${a.awb}`)
  if (config.shiprocket.autoPickup) {
    const pk = await requestPickup(o.shiprocket_shipment_id)
    await addEvent(o.id, o.status, `Pickup requested${pk.scheduled ? ` for ${pk.scheduled}` : ''}`)
    if (o.status === 'confirmed') await changeStatus(o.id, 'packed', { note: 'Courier assigned and pickup booked automatically' })
  }
  return { awb: a.awb }
}

// one-line alert to the store team (ADMIN_NOTIFY_EMAIL) for things that need a human
async function alertTeam(subject, text) {
  if (!config.mail.adminEmail) return
  await sendEmail({ to: config.mail.adminEmail, subject: `[Aruna] ${subject}`, html: `<p style="font-family:Arial,sans-serif;font-size:14px;">${text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])}</p>` }).catch((e) => console.error('[alertTeam]', e.message))
}
