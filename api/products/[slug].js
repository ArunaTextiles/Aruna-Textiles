// GET /api/products/:slug — one product.
import { select } from '../../server/src/db.js'
import { handle, json, lastSegment } from '../../server/src/http.js'

export const GET = handle(async (request) => {
  const slug = lastSegment(request).replace(/[^a-z0-9-]/gi, '').toLowerCase()
  if (!slug) return json({ error: 'Product not found' }, 404)
  const rows = await select(`products?select=slug,data&slug=eq.${encodeURIComponent(slug)}&limit=1`)
  if (!rows.length) return json({ error: 'Product not found' }, 404)
  return json({ product: { ...rows[0].data, slug: rows[0].slug }, ready: true })
})
