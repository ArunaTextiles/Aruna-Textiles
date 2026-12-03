// POST /api/webhooks/fulfillment — Shiprocket courier status updates.
// Shiprocket > Settings > API > Webhooks:
//   URL     https://www.arunatextiles.com/api/webhooks/fulfillment
//           (the URL must NOT contain the word "shiprocket" — Shiprocket rejects such URLs)
//   Token   = SHIPROCKET_WEBHOOK_TOKEN (sent by Shiprocket as the x-api-key header)
// Shiprocket wants a fast 200 or it switches the webhook off, so we always answer 200
// (except a wrong token) and log what we can't process.
import { config, serverReady } from '../../server/src/config.js'
import { json, readJson } from '../../server/src/http.js'
import { handleFulfillmentWebhook } from '../../server/src/orders.js'

export const GET = () => json({ ok: true, service: 'aruna-fulfillment-webhook', ready: serverReady(), tokenSet: !!config.shiprocket.webhookToken })

export async function POST(request) {
  const token = config.shiprocket.webhookToken
  if (token && request.headers.get('x-api-key') !== token) return json({ error: 'unauthorized' }, 401)
  if (!serverReady()) return json({ ok: true, saved: false })
  try {
    return json({ ok: true, ...(await handleFulfillmentWebhook(await readJson(request))) })
  } catch (e) {
    console.error('[fulfillment webhook]', e.message)
    return json({ ok: true, saved: false })
  }
}
