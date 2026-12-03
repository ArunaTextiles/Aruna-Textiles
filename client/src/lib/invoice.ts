// Printable invoice — a self-contained A4 HTML document opened in a new tab, with a
// "Download PDF" button that calls the browser's print dialog (Save as PDF).
// Used by the customer order page and the admin order console.
import type { Order } from './types'

// Seller details. Set VITE_GSTIN (and optionally VITE_SELLER_ADDRESS) in Vercel to
// print them; without a GSTIN the document is an invoice / order receipt, not a tax invoice.
const SELLER = {
  name: 'Aruna Textile',
  address: import.meta.env.VITE_SELLER_ADDRESS || 'Near Jain Jutta Factory, Tej Vihar Colony, Babail Road, Panipat, Haryana 132103, India',
  email: import.meta.env.VITE_ENQUIRY_EMAIL || 'hello@arunatextile.in',
  gstin: import.meta.env.VITE_GSTIN || '',
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const date = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })

const PAY_LABEL: Record<string, string> = {
  paid: 'Paid online',
  cod: 'Cash on Delivery',
  pending: 'Payment pending',
  failed: 'Payment failed',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
}

export function invoiceHtml(o: Order, origin = window.location.origin): string {
  const a = o.address || ({} as Order['address'])
  const discount = Number(o.discount || 0)
  const pay = o.paymentMethod === 'cod' && o.paymentStatus !== 'paid' ? 'Cash on Delivery' : PAY_LABEL[o.paymentStatus] || o.paymentStatus
  const amountDue = o.paymentMethod === 'cod' && o.paymentStatus !== 'paid' ? o.total : 0
  const title = SELLER.gstin ? 'Tax Invoice' : 'Invoice'
  const addr = [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(', ') + (a.pin ? ` – ${a.pin}` : '')].filter(Boolean).map(esc).join('<br>')

  const rows = o.items
    .map(
      (it, i) => `<tr>
        <td class="c">${i + 1}</td>
        <td><div class="iname">${esc(it.name)}</div><div class="imeta">${esc([it.technique, it.size].filter(Boolean).join(' · '))}</div></td>
        <td class="c num">${it.qty}</td>
        <td class="r num">${inr(it.price)}</td>
        <td class="r num">${inr(it.price * it.qty)}</td>
      </tr>`,
    )
    .join('')

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${title} ${esc(o.orderNo)} — Aruna Textile</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Gilda+Display&family=Work+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #efe9df; color: #29231d; font: 13px/1.55 'Work Sans', system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar { position: sticky; top: 0; display: flex; justify-content: center; gap: 10px; padding: 12px; background: #29231d; }
  .bar button { font: 500 12px 'Work Sans', sans-serif; letter-spacing: .12em; text-transform: uppercase; padding: 11px 22px; border: 1px solid #d8bc8a; background: #d8bc8a; color: #29231d; cursor: pointer; }
  .bar button.ghost { background: transparent; color: #f5f1ea; border-color: rgba(245,241,234,.35); }
  .sheet { width: 210mm; max-width: 100%; min-height: 297mm; margin: 24px auto; background: #fff; padding: 16mm 15mm; box-shadow: 0 10px 40px rgba(41,35,29,.12); }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 18px; border-bottom: 2px solid #29231d; }
  .head img { height: 54px; width: auto; }
  .seller { font-size: 11.5px; color: #6b6258; margin-top: 8px; max-width: 280px; }
  .doc { text-align: right; }
  .doc h1 { font: 400 30px/1 'Gilda Display', Georgia, serif; margin: 0 0 10px; letter-spacing: .02em; }
  .doc table { margin-left: auto; border-collapse: collapse; font-size: 12px; }
  .doc td { padding: 2px 0 2px 14px; }
  .doc td:first-child { color: #8a7f72; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; padding: 22px 0; }
  .lbl { font-size: 10px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: #94603a; margin-bottom: 6px; }
  .parties b { font-weight: 600; font-size: 14px; display: block; margin-bottom: 2px; }
  .parties p { margin: 0; color: #4a4239; }
  table.items { width: 100%; border-collapse: collapse; margin-top: 4px; }
  .items th { font-size: 10px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; text-align: left; color: #6b6258; background: #f5f1ea; padding: 10px 10px; border-top: 1px solid #e7ddd0; border-bottom: 1px solid #e7ddd0; }
  .items td { padding: 12px 10px; border-bottom: 1px solid #efe7db; vertical-align: top; }
  .iname { font-weight: 500; }
  .imeta { font-size: 11.5px; color: #8a7f72; }
  .c, .items th.c { text-align: center; } .r, .items th.r { text-align: right; } .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sum { display: flex; justify-content: space-between; gap: 30px; margin-top: 18px; }
  .pay { font-size: 12px; color: #4a4239; max-width: 300px; }
  .pay .pill { display: inline-block; margin-top: 4px; padding: 4px 10px; border-radius: 99px; font-size: 10.5px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; background: ${o.paymentStatus === 'paid' ? '#e3f3e9; color:#2f8a52' : '#f4e7c8; color:#8a5a00'}; }
  table.totals { border-collapse: collapse; min-width: 260px; }
  .totals td { padding: 5px 0; }
  .totals td:last-child { text-align: right; padding-left: 30px; }
  .totals .grand td { border-top: 2px solid #29231d; padding-top: 10px; font: 400 20px 'Gilda Display', Georgia, serif; }
  .totals .muted td { color: #8a7f72; font-size: 12px; }
  .foot { margin-top: 44px; padding-top: 16px; border-top: 1px solid #e7ddd0; display: flex; justify-content: space-between; gap: 20px; font-size: 11.5px; color: #8a7f72; }
  .thanks { font: 400 17px 'Gilda Display', Georgia, serif; color: #29231d; margin-bottom: 4px; }
  @media print { body { background: #fff; } .bar { display: none; } .sheet { margin: 0; width: auto; min-height: 0; padding: 0; box-shadow: none; } }
  @media (max-width: 640px) { .sheet { padding: 22px 18px; margin: 0; } .head, .sum { flex-direction: column; } .doc { text-align: left; } .doc table { margin-left: 0; } .doc td { padding: 2px 14px 2px 0; } .parties { grid-template-columns: 1fr; gap: 18px; } .items th:nth-child(1), .items td:nth-child(1), .items th:nth-child(4), .items td:nth-child(4) { display: none; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">Download PDF / Print</button><button class="ghost" onclick="window.close()">Close</button></div>
<main class="sheet">
  <header class="head">
    <div>
      <img src="${origin}/images/brand/aruna-logo-clear.png" alt="Aruna Textile">
      <div class="seller">${esc(SELLER.address)}<br>${esc(SELLER.email)}${SELLER.gstin ? `<br>GSTIN: <b>${esc(SELLER.gstin)}</b>` : ''}</div>
    </div>
    <div class="doc">
      <h1>${title}</h1>
      <table>
        <tr><td>Invoice no.</td><td><b>INV-${esc(o.orderNo.replace(/^ARN-/, ''))}</b></td></tr>
        <tr><td>Order no.</td><td>${esc(o.orderNo)}</td></tr>
        <tr><td>Order date</td><td>${date(o.createdAt)}</td></tr>
        <tr><td>Payment</td><td>${esc(o.paymentMethod === 'cod' ? 'Cash on Delivery' : 'Online (Razorpay)')}</td></tr>
      </table>
    </div>
  </header>

  <section class="parties">
    <div><div class="lbl">Billed to</div><b>${esc(o.customer?.name)}</b><p>${esc(o.customer?.email)}${o.customer?.phone ? `<br>+91 ${esc(o.customer.phone)}` : ''}</p></div>
    <div><div class="lbl">Shipped to</div><b>${esc(o.customer?.name)}</b><p>${addr}</p></div>
  </section>

  <table class="items">
    <thead><tr><th class="c" style="width:36px">#</th><th>Item</th><th class="c" style="width:50px">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <section class="sum">
    <div class="pay">
      <div class="lbl">Payment status</div>
      <span class="pill">${esc(pay)}</span>
      ${o.trackingNo ? `<div style="margin-top:14px"><div class="lbl">Shipment</div>${esc(o.courier || 'Courier')} · AWB ${esc(o.trackingNo)}</div>` : ''}
    </div>
    <table class="totals">
      <tr><td>Subtotal</td><td class="num">${inr(o.subtotal)}</td></tr>
      ${discount > 0 ? `<tr><td>Discount${o.coupon ? ` (${esc(o.coupon)})` : ''}</td><td class="num">− ${inr(discount)}</td></tr>` : ''}
      <tr><td>Shipping</td><td class="num">${o.shipping > 0 ? inr(o.shipping) : 'Free'}</td></tr>
      <tr class="grand"><td>Total</td><td class="num">${inr(o.total)}</td></tr>
      ${o.refundedAmount ? `<tr class="muted"><td>Refunded</td><td class="num">− ${inr(o.refundedAmount)}</td></tr>` : ''}
      ${amountDue ? `<tr class="muted"><td>Amount due on delivery</td><td class="num">${inr(amountDue)}</td></tr>` : ''}
      <tr class="muted"><td colspan="2" style="text-align:right;padding-left:0">Prices are inclusive of all taxes.</td></tr>
    </table>
  </section>

  <footer class="foot">
    <div><div class="thanks">Thank you for choosing Aruna Textile.</div>Handwoven with care in Panipat, India.</div>
    <div style="text-align:right">Questions about this order?<br>${esc(SELLER.email)}</div>
  </footer>
</main>
</body></html>`
}

/** Open the invoice in a new tab (must be called from a click handler so it isn't blocked). */
export function openInvoice(o: Order) {
  const w = window.open('', '_blank')
  if (!w) {
    alert('Please allow pop-ups for this site to view the invoice.')
    return
  }
  w.document.open()
  w.document.write(invoiceHtml(o))
  w.document.close()
  w.focus()
}
