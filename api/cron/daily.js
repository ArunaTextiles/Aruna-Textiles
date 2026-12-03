// GET /api/cron/daily — Vercel Cron (vercel.json, 03:30 UTC = 09:00 IST).
// Expires unpaid online orders (releases held stock), resumes automatic processing for
// orders that got stuck, and pulls courier status for open shipments (missed webhooks).
// Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.
import { config, serverReady, shiprocketLive } from '../../server/src/config.js'
import { rpc, select } from '../../server/src/db.js'
import { json } from '../../server/src/http.js'
import { autoProcess, finishShipment } from '../../server/src/checkout.js'
import { syncTracking } from '../../server/src/orders.js'

export async function GET(request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!serverReady()) return json({ error: 'server not configured' }, 503)
  const expired = await rpc('expire_unpaid_orders', { p_minutes: config.unpaidHoldMinutes }).catch((e) => `error: ${e.message}`)
  // retry automatic processing for recent orders that got stuck (Shiprocket down, etc.)
  const resumed = []
  const since = new Date(Date.now() - 14 * 86400_000).toISOString()
  const stuck = await select(`orders?select=id,order_no,shiprocket_order_id&status=in.(placed,confirmed)&awb=is.null&created_at=gt.${since}&order=created_at.asc&limit=20`).catch(() => [])
  for (const o of stuck) {
    try {
      resumed.push({ order: o.order_no, ...(o.shiprocket_order_id ? await finishShipment(o.id) : await autoProcess(o.id)) })
    } catch (e) {
      resumed.push({ order: o.order_no, error: e.message })
    }
  }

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
  return json({ ok: true, expired, resumed, synced })
}
