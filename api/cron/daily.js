// GET /api/cron/daily — Vercel Cron (vercel.json, 03:30 UTC = 09:00 IST).
// Expires unpaid online orders (releases held stock) and pulls courier status for
// open shipments as a safety net for missed Shiprocket webhooks.
// Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.
import { config, serverReady, shiprocketLive } from '../../server/src/config.js'
import { rpc, select } from '../../server/src/db.js'
import { json } from '../../server/src/http.js'
import { syncTracking } from '../../server/src/orders.js'

export async function GET(request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!serverReady()) return json({ error: 'server not configured' }, 503)
  const expired = await rpc('expire_unpaid_orders', { p_minutes: config.unpaidHoldMinutes }).catch((e) => `error: ${e.message}`)
  const synced = []
  if (shiprocketLive()) {
    const open = await select('orders?select=id,order_no&awb=not.is.null&status=in.(packed,shipped,out_for_delivery)&order=updated_at.asc&limit=25').catch(() => [])
    for (const o of open) {
      try {
        synced.push({ order: o.order_no, ...(await syncTracking(o.id)) })
      } catch (e) {
        synced.push({ order: o.order_no, error: e.message })
      }
    }
  }
  return json({ ok: true, expired, synced })
}
