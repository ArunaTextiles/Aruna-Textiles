// GET /api/products?technique=&q=  — published catalog from Supabase.
import { select } from '../../server/src/db.js'
import { handle, json, query } from '../../server/src/http.js'

export const GET = handle(async (request) => {
  const qs = query(request)
  const f = []
  const technique = qs.get('technique') || ''
  const q = (qs.get('q') || '').replace(/[%*,()]/g, '')
  if (technique) f.push(`data->>technique=eq.${encodeURIComponent(technique)}`)
  if (q) f.push(`data->>name=ilike.*${encodeURIComponent(q)}*`)
  const where = f.length ? `&${f.join('&')}` : ''
  const rows = await select(`products?select=slug,data&status=eq.published${where}&order=updated_at.desc`)
  return json({ products: rows.map((r) => ({ ...r.data, slug: r.slug })), ready: true })
})
