// POST /api/shipping/rates  { items:[{slug,qty}], pincode, payment }
// Live Shiprocket courier rate for the PIN code (flat fee fallback) + COD availability.
import { quote } from '../../server/src/checkout.js'
import { handle, json, readJson } from '../../server/src/http.js'

export const POST = handle(async (request) => json(await quote(await readJson(request))))
