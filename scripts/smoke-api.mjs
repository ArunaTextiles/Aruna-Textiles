// Local smoke test for the Vercel Functions in /api — invokes each file's GET/POST
// export with a Web Request, exactly like Vercel's Node.js runtime does.
// Run from the server/ folder so server/.env is loaded:
//   cd server && node ../scripts/smoke-api.mjs ..
import { pathToFileURL } from 'node:url'
const root = process.argv[2]
const call = async (file, method, url, body, headers = {}) => {
  const mod = await import(pathToFileURL(`${root}/api/${file}`).href)
  const fn = mod[method]
  if (typeof fn !== 'function') return console.log(`✗ ${method} ${url}: no ${method} export`)
  const req = new Request(`https://www.arunatextiles.com${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  const t = Date.now()
  const res = await fn(req)
  const txt = await res.text()
  console.log(`${res.status} ${method} ${url} (${Date.now() - t}ms) ${txt.slice(0, 220)}`)
}
const slugRes = await (await import(pathToFileURL(`${root}/api/products/index.js`).href)).GET(new Request('https://x/api/products'))
const slug = (await slugRes.json()).products?.[0]?.slug
await call('store/config.js', 'GET', '/api/store/config')
await call('products/index.js', 'GET', '/api/products?technique=Handtufted')
await call('products/[slug].js', 'GET', `/api/products/${slug}`)
await call('products/[slug].js', 'GET', '/api/products/nope')
await call('shipping/rates.js', 'POST', '/api/shipping/rates', { items: [{ slug, qty: 1 }], pincode: '560001', payment: 'online' })
await call('shipping/rates.js', 'POST', '/api/shipping/rates', { items: [{ slug, qty: 1 }], pincode: '12' })
await call('checkout/index.js', 'POST', '/api/checkout', { items: [] })
await call('checkout/[action].js', 'POST', '/api/checkout/verify', { razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_x', razorpay_signature: 'bad', verified: true })
await call('checkout/[action].js', 'POST', '/api/checkout/retry', { orderNo: 'X' })
await call('webhooks/razorpay.js', 'GET', '/api/webhooks/razorpay')
await call('webhooks/razorpay.js', 'POST', '/api/webhooks/razorpay', { event: 'payment.captured' }, { 'x-razorpay-signature': 'bad' })
await call('webhooks/fulfillment.js', 'GET', '/api/webhooks/fulfillment')
await call('admin/[action].js', 'GET', '/api/admin/orders')
await call('cron/daily.js', 'GET', '/api/cron/daily')
await call('custom-order.js', 'POST', '/api/custom-order', { name: '' })
console.log('slug used:', slug)
