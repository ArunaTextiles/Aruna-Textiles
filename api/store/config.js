// GET /api/store/config — what checkout can offer (no secrets).
// Also served at GET /api/health (vercel.json rewrite) as the deployment health check.
import { config, mailLive, paymentsLive, serverReady, shiprocketLive } from '../../server/src/config.js'
import { json } from '../../server/src/http.js'

export function GET() {
  return json({
    ok: true,
    ready: serverReady(),
    onlinePayments: paymentsLive(),
    razorpayMode: config.razorpay.keyId.startsWith('rzp_live_') ? 'live' : config.razorpay.keyId ? 'test' : 'off',
    cod: config.shipping.codEnabled,
    codFee: config.shipping.codFee,
    freeShippingAbove: config.shipping.freeAbove,
    flatShipping: config.shipping.flatFee,
    shiprocket: shiprocketLive(),
    liveRates: shiprocketLive(),
    emails: mailLive(),
  })
}
