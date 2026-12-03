// Product images in Supabase Storage (bucket SUPABASE_IMAGE_BUCKET, public read).
// Uploads go straight from the admin's browser to Supabase with a one-time signed upload
// URL issued here (so big photos never pass through a Vercel function, and only a verified
// admin can get one). Admin-uploaded files live under products/<slug>/ — only files in that
// folder are ever deleted by the dashboard; the original site images are never touched.
import { randomBytes } from 'node:crypto'
import { config } from './config.js'

const bucket = () => config.storage.bucket
const auth = () => ({ apikey: config.supabaseSecret, ...(config.supabaseSecret.startsWith('eyJ') ? { Authorization: `Bearer ${config.supabaseSecret}` } : {}) })
const enc = (path) => path.split('/').map(encodeURIComponent).join('/')

export const publicUrl = (path) => `${config.supabaseUrl}/storage/v1/object/public/${bucket()}/${enc(path)}`

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }

/** A signed upload slot for one product photo → { path, token, publicUrl } */
export async function signedUpload(slug, contentType) {
  const ext = TYPES[contentType]
  if (!ext) throw Object.assign(new Error('Upload a JPG, PNG, WebP or AVIF image.'), { status: 400 })
  const safeSlug = String(slug || 'new').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'new'
  const path = `products/${safeSlug}/${Date.now().toString(36)}-${randomBytes(4).toString('hex')}.${ext}`
  const res = await fetch(`${config.supabaseUrl}/storage/v1/object/upload/sign/${bucket()}/${enc(path)}`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`Could not prepare the upload (${body.message || body.error || res.status}). Check the "${bucket()}" storage bucket exists.`), { status: 502 })
  const token = new URL(body.url, 'http://x').searchParams.get('token')
  if (!token) throw Object.assign(new Error('Storage did not return an upload token.'), { status: 502 })
  return { path, token, bucket: bucket(), publicUrl: publicUrl(path) }
}

/** Storage path of a URL — only for admin-uploaded files (products/…) in our bucket. */
export function ownedPath(url) {
  const prefix = `${config.supabaseUrl}/storage/v1/object/public/${bucket()}/`
  if (typeof url !== 'string' || !url.startsWith(prefix)) return null
  const path = decodeURIComponent(url.slice(prefix.length).split('?')[0])
  return path.startsWith('products/') && !path.includes('..') ? path : null
}

/** Delete admin-uploaded files by URL (others are ignored). Returns how many were removed. */
export async function deleteImages(urls) {
  const paths = [...new Set((urls || []).map(ownedPath).filter(Boolean))]
  if (!paths.length) return 0
  const res = await fetch(`${config.supabaseUrl}/storage/v1/object/${bucket()}`, {
    method: 'DELETE',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  })
  if (!res.ok) console.warn('[storage] delete failed', res.status, await res.text().catch(() => ''))
  return res.ok ? paths.length : 0
}

/** Every admin-uploaded file for a product (products/<slug>/…). */
export async function listProductFiles(slug) {
  const res = await fetch(`${config.supabaseUrl}/storage/v1/object/list/${bucket()}`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: `products/${slug}/`, limit: 1000 }),
  })
  if (!res.ok) return []
  const rows = await res.json().catch(() => [])
  return rows.filter((r) => r.name && r.id).map((r) => publicUrl(`products/${slug}/${r.name}`))
}
