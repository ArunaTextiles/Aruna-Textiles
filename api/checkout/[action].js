// POST /api/checkout/verify  { razorpay_order_id, razorpay_payment_id, razorpay_signature }
//   Verifies the Razorpay Checkout signature server-side and marks the order paid.
// POST /api/checkout/retry   { orderNo }  (signed in)
//   Reopens payment for an unpaid online order → a fresh Razorpay order.
// POST /api/checkout/create  — alias of POST /api/checkout.
import { confirmPayment, createCheckout, retryPayment } from '../../server/src/checkout.js'
import { currentUser } from '../../server/src/db.js'
import { handle, json, lastSegment, readJson } from '../../server/src/http.js'

export const POST = handle(async (request) => {
  const action = lastSegment(request)
  const body = await readJson(request)
  if (action === 'verify') {
    // never trust a client-sent "verified" flag: the signature is always checked
    const r = await confirmPayment(body)
    return json({ ok: true, orderNo: r.orderNo, late: r.late })
  }
  if (action === 'retry') return json(await retryPayment(String(body.orderNo || ''), await currentUser(request)))
  if (action === 'create') return json(await createCheckout(body, await currentUser(request)))
  return json({ error: 'Not found' }, 404)
})
