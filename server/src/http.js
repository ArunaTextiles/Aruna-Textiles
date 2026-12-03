// Shared helpers for the Vercel Functions in /api.
//
// Every file in /api exports Web-standard method handlers — `export const GET = ...`,
// `export const POST = ...` — taking a Request and returning a Response (same pattern as
// the Kridhya reference). Do NOT use `export default (req) => Response`: on Vercel's
// Node.js runtime a default export is called as a Node (req, res) handler, the returned
// Response is ignored and the request hangs until it times out.
import { serverReady } from './config.js'

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export async function readJson(request) {
  try {
    return await request.json()
  } catch {
    return {}
  }
}

export const query = (request) => new URL(request.url).searchParams

// Last path segment, e.g. /api/checkout/verify -> "verify" (used by [param].js files).
export const lastSegment = (request) => decodeURIComponent(new URL(request.url).pathname.split('/').filter(Boolean).pop() || '')

export const notReady = () => json({ error: 'The store server is not configured yet (SUPABASE_URL / SUPABASE_SECRET_KEY).' }, 503)

// Wraps a handler: checks the server is configured, user-facing errors (status < 500)
// keep their message, anything else becomes a generic 500 (details go to the logs).
export const handle = (fn, { requireReady = true } = {}) => async (request) => {
  if (requireReady && !serverReady()) return notReady()
  try {
    return await fn(request)
  } catch (e) {
    if (e?.status && e.status < 500) return json({ error: e.message }, e.status)
    console.error('[api]', request.method, request.url, e)
    return json({ error: e?.status === 502 ? e.message : 'Something went wrong. Please try again.' }, e?.status === 502 ? 502 : 500)
  }
}
