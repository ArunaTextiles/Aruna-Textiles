// Server config — read from environment only, never reaches the browser.
import 'dotenv/config'

const env = (k, d = '') => (process.env[k] ?? d).trim()
const num = (k, d) => (process.env[k] ? Number(process.env[k]) : d)

export const config = {
  port: num('PORT', 4000),
  siteUrl: env('SITE_URL', 'http://localhost:5173'),
  // CORS origin for the API (the storefront). Same origin when client + API are
  // deployed together on Vercel; set this when they're split. '*' = any origin.
  corsOrigin: env('ALLOW_CORS_ORIGIN', env('SITE_URL') || '*'),

  // Supabase (server-only secret key / service role — bypasses RLS)
  supabaseUrl: env('SUPABASE_URL').replace(/\/+$/, ''),
  supabaseSecret: env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY'),

  // Razorpay
  razorpay: {
    keyId: env('RAZORPAY_KEY_ID'),
    keySecret: env('RAZORPAY_KEY_SECRET'),
    webhookSecret: env('RAZORPAY_WEBHOOK_SECRET'),
  },

  // Shipping — flat fee is the fallback; when Shiprocket is configured the
  // live courier rate for the delivery PIN code is used instead.
  shipping: {
    flatFee: num('SHIPPING_FLAT_FEE', 499),
    freeAbove: num('FREE_SHIPPING_ABOVE', 25000),
    codEnabled: env('COD_ENABLED', 'true') !== 'false',
    codFee: num('COD_FEE', 0),
    codMax: num('COD_MAX_ORDER', 0), // 0 = no COD order-value cap
  },

  // Shiprocket (https://apidocs.shiprocket.in). Uses a *Shiprocket API user's*
  // email + password, not the account login. Until these are set the store
  // ships at the flat fee and shipment hand-off is skipped.
  shiprocket: {
    email: env('SHIPROCKET_EMAIL'),
    password: env('SHIPROCKET_PASSWORD'),
    pickupLocation: env('SHIPROCKET_PICKUP_LOCATION', 'Primary'), // pickup address nickname in Shiprocket
    pickupPincode: env('SHIPROCKET_PICKUP_PINCODE'),
    // Automatic fulfilment (default ON): right after a verified payment / COD order the
    // order goes to Shiprocket, the best courier is assigned (AWB) and pickup is booked.
    // Set SHIPROCKET_AUTO_AWB=false / SHIPROCKET_AUTO_PICKUP=false to do those by hand.
    autoAwb: env('SHIPROCKET_AUTO_AWB', 'true') !== 'false',
    autoPickup: env('SHIPROCKET_AUTO_PICKUP', 'true') !== 'false',
    webhookToken: env('SHIPROCKET_WEBHOOK_TOKEN'), // x-api-key the Shiprocket webhook must send
    weightPerItemKg: num('SHIP_WEIGHT_PER_ITEM_KG', 1.5), // a packed rug is a heavy, bulky parcel
    box: { length: num('SHIP_BOX_LENGTH_CM', 120), breadth: num('SHIP_BOX_BREADTH_CM', 80), height: num('SHIP_BOX_HEIGHT_CM', 10) },
  },

  // Automatic order processing: a paid (verified) or COD order is confirmed on its own.
  // AUTO_CONFIRM_COD=false keeps COD orders at "New" until the team confirms them by hand.
  autoConfirm: {
    online: env('AUTO_CONFIRM_PAID', 'true') !== 'false',
    cod: env('AUTO_CONFIRM_COD', 'true') !== 'false',
  },

  // Unpaid online orders are held (stock reserved) for this long before the cron expires them
  unpaidHoldMinutes: num('UNPAID_ORDER_MINUTES', 30),

  // Brevo transactional email
  mail: {
    brevoKey: env('BREVO_API_KEY'),
    fromEmail: env('MAIL_FROM_EMAIL'),
    fromName: env('MAIL_FROM_NAME', 'Aruna Textile'),
    adminEmail: env('ADMIN_NOTIFY_EMAIL'), // cc on new orders
  },

  // Supabase storage bucket for product / editorial images
  storage: {
    bucket: env('SUPABASE_IMAGE_BUCKET', 'aruna-images'),
  },

  // Storefront coupon codes — single source of truth, kept in sync with
  // client/src/lib/coupons.ts (which only mirrors the *validity* for UI).
  // kind: 'fixed' (₹ value) or 'percent' (value out of 100).
  coupons: [
    { code: 'ARUNA500', kind: 'fixed', value: 500, minOrder: 0 },
  ],
}

export const serverReady = () => !!(config.supabaseUrl && config.supabaseSecret)
export const paymentsLive = () => !!(config.razorpay.keyId && config.razorpay.keySecret)
export const mailLive = () => !!(config.mail.brevoKey && config.mail.fromEmail)

// Shiprocket is live when the API credentials + a pickup pincode are set.
// Until then everything gracefully degrades to the flat-fee shipping.
export const shiprocketLive = () => !!(config.shiprocket.email && config.shiprocket.password && config.shiprocket.pickupPincode)
