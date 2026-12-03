// POST /api/custom-order — custom rug request from the Customize drawer.
import { insert } from '../server/src/db.js'
import { handle, json, readJson } from '../server/src/http.js'

const s = (v, n = 500) => (v == null ? null : String(v).slice(0, n))

export const POST = handle(async (request) => {
  const c = await readJson(request)
  if (!c.name || !c.email) return json({ error: 'Name and email are required.' }, 400)
  await insert('custom_orders', {
    technique: s(c.technique), shape: s(c.shape), width: s(c.width), length: s(c.length), unit: s(c.unit),
    quantity: s(c.quantity), material: s(c.material), project: s(c.project), colours: s(c.colours),
    idea: s(c.idea, 4000), name: s(c.name), email: s(c.email), phone: s(c.phone), country: s(c.country),
    created_at: new Date().toISOString(),
  })
  return json({ ok: true })
})
