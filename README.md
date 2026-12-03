# Aruna Textile — storefront, payments, shipping, admin

One Vercel project: the React storefront (`client/`) + serverless API (`api/`) + a daily cron,
on a Supabase database. Payments by Razorpay, shipping by Shiprocket, email by Brevo.

```
aruna-fullstack/
├── api/                 Vercel Functions — one file per route (Web GET/POST handlers)
├── server/src/          shared server logic: checkout, razorpay, shiprocket, orders,
│                        email (Brevo), adminCode (admin 2-step sign-in), db, http
├── server/src/index.js  LOCAL dev server — serves the same api/ files on :4000
├── client/src/          storefront (React + TS + Vite)
│   ├── admin/           admin dashboard (/admin) — its own app
│   ├── pages/OrderDetail.tsx   customer order tracking
│   └── lib/invoice.ts          printable invoice (customer + admin)
├── db/                  SQL to run in Supabase (in order) + email-templates/
└── vercel.json          build, SPA rewrites, /api/health alias, cron
```

## Authentication (same design as the Kridhya reference)

| Who | How they sign in | Emails sent by |
|---|---|---|
| Customers | Supabase Auth: **email + 6-digit code**, or **email + password** (sign-up confirmed by email, forgot-password by email link) | Supabase → **Brevo SMTP**, Aruna templates in `db/email-templates/` |
| Admins | **Password, then a 6-digit code** emailed to the admin. The code is tied to that sign-in session, stored only as a hash, expires in 10 min, 5 tries, 45 s resend limit. Session valid 12 h. **Forgot password:** emailed 6-digit reset code (same limits; never reveals whether an email is an admin) → new password (10+ chars) → every admin session of that account is signed out → sign in again with password + code. | Our API → **Brevo API** |

A password alone never gives admin access: the database's `is_admin()` (used by every admin
security rule) and the API (`verifiedAdmin`) both require the emailed-code step.

## One-time setup

### 1 · Supabase — SQL Editor (run each file once, in order; all are safe to re-run)
1. `db/schema.sql` (new project only), `db/005_grants.sql`, `db/006_customer_bag.sql`
2. `db/007_shiprocket.sql` — Shiprocket columns + token store
3. `db/008_seed_catalog.sql` — catalogue (or `node server/scripts/seed-catalog.mjs`)
4. `db/009_order_timeline.sql` — real order timeline for the customer tracking page
5. `db/010_admin_login_code.sql` — admin 2-step sign-in + admin forgot password
6. **`db/011_secure_payments.sql` — REQUIRED for security**: payment amount check + makes the
   server-only database functions (mark paid, change status, create order…) callable by the
   server only. Before this, the public website key could call them. The last query it runs
   should show `false` in every column.
7. Make yourself an admin: create the user in **Authentication → Users → Add user** (tick
   *Auto Confirm*), then
   ```sql
   insert into public.admins (user_id) select id from auth.users where lower(email) = lower('you@example.com') on conflict do nothing;
   ```

### 2 · Supabase — Authentication settings
- **URL Configuration:** Site URL `https://www.arunatextiles.com`; Redirect URLs
  `https://www.arunatextiles.com/**` and `http://localhost:5173/**`.
- **Emails → SMTP Settings → Enable custom SMTP (Brevo):** host `smtp-relay.brevo.com`, port `587`,
  username = your Brevo SMTP login, password = a Brevo **SMTP key** (Brevo → SMTP & API → SMTP),
  sender = an address verified in Brevo, sender name `Aruna Textile`.
- **Emails → Templates:** paste each file from `db/email-templates/` (subject is in its first line):
  Magic Link, Confirm signup, Reset Password, Change Email Address. They share the order emails'
  layout (Aruna logo header); after changing `server/src/email.js` regenerate them with
  `node scripts/build-auth-emails.mjs` and paste again.
- **Rate limits:** with custom SMTP you can raise "emails per hour" (e.g. 100).
- **Providers → Email:** Confirm email ON, minimum password length 8, leaked-password protection ON.

### 3 · Vercel — Environment Variables (Production), then redeploy
| Variable | Value |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Supabase → Settings → API (service role / secret key) |
| `SITE_URL` | `https://www.arunatextiles.com` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay → API keys (**`rzp_live_…`** to take real money) |
| `RAZORPAY_WEBHOOK_SECRET` | the secret you set on the Razorpay webhook |
| `BREVO_API_KEY` | Brevo → SMTP & API → **API keys** (`xkeysib-…`) |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | a sender verified in Brevo, `Aruna Textile` |
| `ADMIN_NOTIFY_EMAIL` | optional — bcc on new-order emails |
| `CRON_SECRET` | any long random string |
| `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD` | a Shiprocket **API user** (Settings → API → Create API user) |
| `SHIPROCKET_PICKUP_PINCODE`, `SHIPROCKET_PICKUP_LOCATION` | your pickup PIN + pickup nickname |
| `SHIPROCKET_WEBHOOK_TOKEN` | any random string (also set in Shiprocket) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase URL + anon/publishable key (browser) |
| `VITE_WHATSAPP_NUMBER`, `VITE_ENQUIRY_EMAIL` | contact details shown to customers |
| `VITE_GSTIN` | optional — printed on invoices (makes them "Tax Invoice") |

Leave **`VITE_API_URL` empty** (the API is on the same domain). Without the Shiprocket vars the
store charges a flat ₹499 shipping (free above ₹25,000) and you ship manually.

### 4 · Webhooks
- **Razorpay** → `https://www.arunatextiles.com/api/webhooks/razorpay`, secret =
  `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `payment.failed`, `order.paid`,
  `refund.created`, `refund.processed`, `refund.failed`.
- **Shiprocket** → `https://www.arunatextiles.com/api/webhooks/fulfillment`, token =
  `SHIPROCKET_WEBHOOK_TOKEN`.

Check: `https://www.arunatextiles.com/api/health` → `{"ok":true,"ready":true,…}`.

## Automatic order processing
After a **verified** payment (or a new COD order) the order runs itself:
**New → Confirmed** (auto) → sent to **Shiprocket** → best courier + AWB assigned → pickup booked →
**Packed**. Courier scans then move it to **Shipped → Out for delivery → Delivered** (Shiprocket
webhook; the daily cron catches missed updates and retries anything that got stuck). Customers are
emailed at each stage. Every step is on the order timeline; any step can also be done by hand.

Payment is verified before anything ships: Razorpay signature (HMAC) → payment fetched from Razorpay
and matched to our Razorpay order → captured → **amount and currency must equal the order total**
(a mismatch is held for review, never shipped, and `ADMIN_NOTIFY_EMAIL` is alerted). Only paid
(verified) or COD orders can reach the courier, and the shipment's declared value — the COD amount —
must equal the order total.

Switches (Vercel env, all default on): `AUTO_CONFIRM_PAID`, `AUTO_CONFIRM_COD` (set `false` to
confirm COD orders by hand), `SHIPROCKET_AUTO_AWB`, `SHIPROCKET_AUTO_PICKUP`.

## Admin dashboard — `/admin`
Overview (revenue, orders to fulfil, setup status) · Orders (views, search, CSV export) ·
Order detail (move through stages with customer emails, Shiprocket create/courier/AWB/pickup/
label/tracking, Razorpay payment check + full/partial refunds, invoice, internal note, resend
emails, timeline) · Products (create, edit, delete; upload / reorder / remove photos — stored in the `aruna-images` bucket under `products/`; stock; publish) · Custom requests.

## Local development
```bash
npm install                      # root (build tooling + client deps)
cd server && npm install && cp .env.example .env   # fill in keys
npm run dev                      # API on http://localhost:4000 (serves the api/ files)
cd ../client && npm run dev      # storefront on http://localhost:5173 (proxies /api)
node ../scripts/smoke-api.mjs .. # from server/: calls every function like Vercel does
```

## API
| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` · `/api/store/config` | status + what checkout offers (no secrets) |
| GET | `/api/products` · `/api/products/:slug` | catalogue |
| POST | `/api/shipping/rates` | Shiprocket live rate (or flat fee) + COD availability |
| POST | `/api/checkout` | create order (prices/stock from DB) + Razorpay order |
| POST | `/api/checkout/verify` · `/retry` | verify Razorpay signature / reopen payment |
| POST | `/api/custom-order` | "Design & Customize" request |
| POST | `/api/webhooks/razorpay` · `/fulfillment` | Razorpay / Shiprocket events |
| GET | `/api/cron/daily` | expire unpaid orders, sync tracking (Vercel Cron) |
| POST | `/api/admin/code` | admin sign-in step 2 (status/send/verify/signout) |
| GET/POST | `/api/admin/orders` · `order` · `products` · `custom-orders` | admin (verified session only) |

11 functions — Vercel Hobby allows 12. All money and stock is computed on the server; the browser
only sends slugs + quantities.
