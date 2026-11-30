# Aruna Textile — Full-Stack Production Build

Conversion of the static `index.html` site into a production web application.

```
aruna-fullstack/
├── coming-soon/  Single self-contained "Coming Soon" page (deploy now)
├── client/   React 18 + TypeScript + Vite storefront
│   ├── src/pages/        Home, Shop, Product, Checkout, Account, Admin, Contact
│   ├── src/components/   Nav, Hero, CartDrawer, CustomizeModal, Lightbox, …
│   ├── src/context/      Cart (localStorage) + Auth (Supabase email-OTP)
│   ├── src/lib/          api client, razorpay loader, supabase client
│   └── public/           images/ + video/ (source media, 37 MB)
├── server/   Node + Express API (the backend)
│   ├── src/              app, config, db (Supabase REST), checkout, orders,
│   │                     razorpay, email (Brevo)
│   └── scripts/          upload-images.mjs (pushes media to Supabase storage)
└── db/       Supabase Postgres (the database)
    ├── schema.sql        tables + RLS + server functions
    └── seed.sql          starting catalogue
```

## Stack

| Layer     | Tech |
|-----------|------|
| Frontend  | React + TypeScript + Vite, react-router, Supabase JS |
| Backend   | Node.js + Express |
| Database  | Supabase Postgres (via Supabase REST, service-role key) |
| Auth      | Supabase Auth (email OTP for customers, admin list for staff) |
| Payments  | Razorpay (orders, verify, webhook, refunds) |
| Email     | Brevo transactional API |
| Images    | Supabase Storage (bucket `aruna-images`) |
| Shipping  | Flat fee now — **Shiprocket stubbed** (`pushToShiprocket`) until you confirm |

## 0. Coming Soon page (deploy while the app is still in development)

`coming-soon/` is a single self-contained page that carries the exact Aruna
ivory/white design (tokens + fonts pulled from `index.html`). No build step,
no dependencies.

- **Local:** just open `coming-soon/index.html`, or `python -m http.server` in that folder.
- **Netlify / Vercel / GitHub Pages:** drag the `coming-soon` folder (or publish it
  as the site root) — it's plain static HTML/CSS/JS, nothing to configure.
- **Waitlist:** submissions are stored in `localStorage`. To actually capture
  them, set `NOTIFY_ENDPOINT` at the top of the `<script>` block (e.g. a Formspree
  or Supabase table-insert URL). Until the app ships you can point your domain
  at this page, then switch it to the built `client/` + `server/` app.

## 1. Set up Supabase (database + images + auth)

1. Create a project at https://supabase.com.
2. **SQL Editor → New query**: run `db/schema.sql` top to bottom.
3. **Storage → New bucket**: create `aruna-images` (public).
   Then from `server/`: `npm install`, set your env (below), and `npm run db:upload-images`.
4. **Auth → Providers → Email**: keep "Confirm email" off so first-time OTP users
   sign in without confirmation. Add your own Supabase Auth user, then insert it
   into `public.admins` (SQL Editor):
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@yourdomain.com';
   ```
5. Copy the **anon key** (Settings → API) for the client and the
   **service_role key** for the server.
6. Run `db/seed.sql`, then fix the image paths in the rows to your storage URL
   (or set `SUPABASE_IMAGE_BUCKET` and have the server rewrite the `/aruna-images/…`
   paths to the CDN).
7. **Run `db/006_customer_bag.sql`** — adds the `carts` + `customer_profiles`
   tables so a signed-in customer's bag and delivery details persist on their
   account (Kridhya pattern: the bag you enter before signing in is waiting on
   any device after sign-in).

## Auth emails — the two settings that make OTP / reset links work correctly

The app code (`client/src/lib/auth.ts`) is correct; two **Supabase dashboard**
settings decide how the emails actually look and where their links land.
Change these in *Authentication → URLs* and *Authentication → Templates*:

1. **URL Configuration**
   - **Site URL:** `https://arunatextiles.com`
     (Local dev links point at `localhost:5173` — that is by design; the
     app sets `emailRedirectTo` to the page the user is on when they tap
     "Email me a code / confirm / reset", so the link's base is right either way.)
   - **Redirect URLs:** add `https://arunatextiles.com/**` and
     `http://localhost:5173/**`. Without the `/**` wildcard, Supabase rejects
     link destinations other than the exact Site URL — the classic symptom is
     "the email link just signs me in on the homepage".

2. **Email templates** (the default templates render **only a link, no code** —
   that is why "Email me a sign-in code" arrives with no 6-digit code, and why
   the reset link goes wherever the template says). Replace the link in each
   template with a `token_hash` URL so the *app* verifies it (works in any
   browser/profile; scanners that pre-open links can't use the token up):

   | Template | Replace the `{{ .ConfirmationURL }}` / `{{ .RecoveryURL }}` link with | Also add |
   |---|---|---|
   | **Sign In** (magic link / OTP) | `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email` | show the code: `{{ .Token }}` |
   | **Confirm signup** | `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=signup` | — |
   | **Reset password** | `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=recovery` | — |
   | **Change email** | `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email_change` | — |

   Note: the links land on `/account` on purpose. The app's sign-in gate and
   the global recovery handler in `App.tsx` pick the link up wherever it
   lands, and `client/src/lib/destination.ts` carries the user forward to the
   page they were actually on when they started the flow — never the homepage.

   A ready-to-paste **"Sign In" template** that shows the code *and* the link:

   ```
   Subject: Sign in to Aruna Textile

   {{ .UserName }},

   Use this 6-digit code to sign in to Aruna Textile:

       {{ .Token }}

   It expires in 10 minutes. If you didn't ask for this, you can safely ignore
   this email.

   Or sign in with this link (opens in a new tab):
   {{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email
   ```

   A **"Reset password" template**:

   ```
   Subject: Reset your Aruna Textile password

   {{ .UserName }},

   Choose a new password for your account:
   {{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=recovery

   If you didn't request this, ignore this email — your password has not
   changed.
   ```

3. **Security settings** (Authentication → Providers → Email + Sessions), the
   dashboard side of the spec's OTP / reset-token requirements:

   | Setting | Value | Why |
   |---|---|---|
   | **Password reset expires in** | `0.5` hours (30 min) | spec: reset links expire within 15–30 min; single-use is built in (a used token_hash can't be re-verified) |
   | **Email OTP expiry** | `1` hour (minimum the platform allows) | Supabase's floor is 1h; the *app* additionally caps verification at 5 attempts per code and forces a fresh code (resending invalidates the old one server-side), which is what bounds real exposure |
   | **Rate limits** → "Verify OTP" | `30` requests / 5 min | bounds brute-force against any code; the app's 60s resend cooldown + Supabase's per-email send limit stack on top |
   | **Sessions → Allow multiple active sessions** | leave as-is | after a password reset Supabase ends the recovery session; the customer signs in fresh (spec: "invalidate existing sessions after password reset") |
   | **Sessions → Refresh token rotation** | on (default) | renews credentials per use; limits replay of a stolen token |

   Everything else in the spec's OTP list (six-digit codes, six-box input with
   focus progression / paste / backspace, 60-second resend cooldown, 5-attempt
   cap, no plain-text storage) lives in the app: `OtpInput.tsx`, `SignIn.tsx`,
   and Supabase's own token store (OTP hashes are generated and validated
   server-side; the app never sees or stores a code after it's verified).

## 2. Backend — two ways to run it (your choice)

The API logic lives once, in `server/src/*.js` (db, checkout, razorpay, email,
orders). It's exposed two ways so you can start on either and switch later:

### A. Serverless on Vercel (recommended — zero extra hosting)
Everything ships in **one Vercel project**: the static storefront (`client/dist`)
+ the API (`api/*.js` functions) + the daily cron.

```
api/          ← Vercel Functions (Web API) wrapping the shared server/src modules
vercel.json   ← build the client, serve client/dist, SPA rewrites, /api cache headers,
                cron 30 3 * * * → /api/cron/daily
package.json  ← root: the build tooling + `npm run build` (what Vercel runs)
```

1. Push this folder to GitHub, import the repo on Vercel (Framework: Other)
2. Add the **Environment Variables** (same list as below): `SUPABASE_URL`,
   `SUPABASE_SECRET_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
   `RAZORPAY_WEBHOOK_SECRET`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`,
   `MAIL_FROM_NAME`, `ADMIN_NOTIFY_EMAIL`, `CRON_SECRET` (any random string),
   and the **build-time** vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
   `VITE_RAZORPAY_KEY_ID` (leave `VITE_API_URL` empty — API is same-origin)
3. Deploy. The Razorpay webhook URL is then `https://<your-domain>/api/webhooks/razorpay`.
   Vercel Cron runs `/api/cron/daily` (guarded by `CRON_SECRET`) daily.

Verified locally: every function in `api/` passes a Web-Request smoke test, and
`npm run build` (root) produces `client/dist` exactly as `vercel.json` expects.

### B. Persistent Node/Express on Render/Railway (your "safe side")
```bash
cd server
cp .env.example .env      # fill in Supabase, Razorpay, Brevo keys
npm install
npm run dev               # → http://localhost:4000  (health at /health)
```
Then set `VITE_API_URL=https://your-api-host` in the client and deploy the client
static build to Vercel/Netlify.

**Both paths share the same modules and the same database — switching is just
repointing the deploy; no code change.**

## 3. Client (frontend)

```bash
cd client
cp .env.example .env.local
#   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_RAZORPAY_KEY_ID
npm install
npm run dev               # → http://localhost:5173  (proxies /api → :4000)
```

## 4. Shiprocket (later, when you confirm)

The integration point is already in place:
- `server/src/checkout.js` → `pushToShiprocket(orderId)` (returns `{skipped:true}` now)
- `server/src/config.js` → add `shiprocket: { email, password, pickupPincode, … }`
- Add `SHIPOCKET_*` env vars, implement `createShipment`/`assignAwb`/webhook the same
  way the reference `shiprocket.js` does, and flip `pushToShiprocket` to the real call.

## API surface

| Method | Route | Purpose |
|--------|-------|---------|
| GET | `/api/products` | published catalogue (?technique=&q=) |
| GET | `/api/products/:slug` | single product |
| POST | `/api/checkout` | create order (+ Razorpay order for online) |
| POST | `/api/checkout/verify` | confirm payment (checkout callback) |
| POST | `/api/checkout/retry` | reopen an unpaid order's payment (signed in) |
| POST | `/api/shipping/rates` | live shipping quote for the cart + PIN |
| POST | `/api/custom-order` | save a "Design & Customize" request |
| POST | `/api/webhooks/razorpay` | Razorpay events (signature-checked) |
| GET | `/api/admin/orders` · `custom-orders` | admin lists (admin JWT) |
| POST | `/api/admin/order` | status / refund / info |
| POST | `/api/admin/products` | upsert a product |
| GET | `/api/auth/verify` | check a customer JWT |

All money and stock is computed on the server (`db` prices, `create_order` function);
the browser only sends slugs + quantities.
