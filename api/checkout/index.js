// POST /api/checkout  { customer, address, items, coupon, note, payment:'online'|'cod' }
// Creates the order (prices + stock from the database, shipping from Shiprocket or the
// flat fee) and, for online payment, the Razorpay order the browser opens Checkout with.
import { createCheckout } from '../../server/src/checkout.js'
import { currentUser } from '../../server/src/db.js'
import { handle, json, readJson } from '../../server/src/http.js'

export const POST = handle(async (request) => json(await createCheckout(await readJson(request), await currentUser(request))))
