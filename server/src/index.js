// Local API server for development (npm run dev:server → http://localhost:4000).
//
// It does not re-implement any route: it serves the very same files Vercel deploys from
// /api (Web-standard GET/POST handlers), using Vercel's file-based routing rules:
//   /api/checkout          → api/checkout/index.js
//   /api/checkout/verify   → api/checkout/[action].js
//   /api/health            → api/store/config.js   (vercel.json rewrite)
// so whatever works here works the same in production.
import 'dotenv/config'
import { createServer } from 'node:http'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { config, mailLive, paymentsLive, serverReady, shiprocketLive } from './config.js'

const API = resolve(dirname(fileURLToPath(import.meta.url)), '../../api')
const REWRITES = { '/api/health': '/api/store/config' }

function resolveRoute(pathname) {
  const parts = (REWRITES[pathname] || pathname).split('/').filter(Boolean).slice(1) // drop "api"
  if (parts.some((p) => p.startsWith('_') || p.includes('..'))) return null
  const exact = join(API, ...parts) + '.js'
  if (parts.length && existsSync(exact)) return exact
  const index = join(API, ...parts, 'index.js')
  if (existsSync(index)) return index
  const dir = join(API, ...parts.slice(0, -1))
  if (!parts.length || !existsSync(dir)) return null
  const dyn = readdirSync(dir).find((f) => /^\[[^.\]]+\]\.js$/.test(f))
  return dyn ? join(dir, dyn) : null
}

const readBody = (req) =>
  new Promise((ok, fail) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => ok(Buffer.concat(chunks)))
    req.on('error', fail)
  })

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    const file = url.pathname.startsWith('/api/') || url.pathname === '/api' ? resolveRoute(url.pathname) : null
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Not found' }))
      return
    }
    const mod = await import(pathToFileURL(file).href)
    const fn = mod[req.method === 'HEAD' ? 'GET' : req.method]
    if (typeof fn !== 'function') {
      res.writeHead(405, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: `${req.method} not allowed` }))
      return
    }
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    const response = await fn(new Request(url, { method: req.method, headers, body }))
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (e) {
    console.error('[dev api]', req.method, req.url, e)
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Dev server error — see the terminal.' }))
  }
}).listen(config.port, () => {
  console.log(`\n  Aruna Textile API (serving /api files) on http://localhost:${config.port}`)
  console.log(`  Supabase ready: ${serverReady()}`)
  console.log(`  Razorpay:       ${paymentsLive()}`)
  console.log(`  Shiprocket:     ${shiprocketLive()}`)
  console.log(`  Brevo emails:   ${mailLive()}`)
  console.log(`  health:         GET /api/health\n`)
})
