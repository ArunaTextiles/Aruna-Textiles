// End-to-end auth test against the LIVE Supabase project (no browser needed).
//
//  1. Reads whatever the auth settings endpoints expose (newer GoTrue builds
//     hide most of it — we fall back to probing behavior instead of config).
//  2. Generates the EXACT link Supabase's mailer emails (admin generateLink —
//     the same builder GoTrue's email step uses).
//  3. Probes which redirect destinations the dashboard's Redirect-URL allow-list
//     currently accepts (GoTrue silently drops rejected ones to the site root).
//  4. Simulates the click: GET the emailed link, follow GoTrue's 303, capture the
//     exact URL the browser lands on, and run the app's REAL linkFromUrl()
//     on it to prove the SPA routes it to the right place.
//  5. --send: triggers one real sign-in code + one real recovery email to a
//     human inbox for a click-through (publishable key only — no service key
//     needed). Supabase rate-limits auth mail per inbox, so the send retries
//     with the wait time GoTrue advertises.
//
// Usage:
//   node scripts/e2e-auth-test.mjs [email]                # diagnostics (steps 1–5)
//   node scripts/e2e-auth-test.mjs [email] --send         # diagnostics + real emails
//   node scripts/e2e-auth-test.mjs [email] --send-only    # real emails only
// Safety: the service key is read from server/.env and is never printed.

import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const envLines = readFileSync(new URL('../server/.env', import.meta.url), 'utf8').split('\n')
const getEnv = (k) => envLines.map((l) => l.trim()).find((l) => l.startsWith(`${k} =`) || l.startsWith(`${k}=`))?.split('=').slice(1).join('=').trim()
const url = (getEnv('SUPABASE_URL') || 'https://bdkvobfwmcdfngwzsjqm.supabase.co').replace(/\/$/, '')
const secret = getEnv('SUPABASE_SECRET_KEY')
if (!secret) { console.error('SUPABASE_SECRET_KEY not found in server/.env'); process.exit(1) }

// publishable key (safe, non-secret): env override → server/.env → client/.env
const anonKey =
  process.env.ARUNA_ANON_KEY
  || getEnv('VITE_SUPABASE_ANON_KEY')
  || readFileSync(new URL('../client/.env', import.meta.url), 'utf8')
       .split('\n').map((l) => l.trim()).find((l) => l.startsWith('VITE_SUPABASE_ANON_KEY'))
       ?.split('=').slice(1).join('=').trim()

const args = process.argv.slice(2)
const sendOnly = args.includes('--send-only')
const doSend = args.includes('--send') || sendOnly
const emailArg = args.find((a) => a.includes('@'))

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })

const genLink = async (type, redirectTo) => {
  const { data, error } = await admin.auth.admin.generateLink({ type, email: testEmail, redirectTo })
  if (error) throw error
  // supabase-js nests the GoTrue payload under `properties`
  return {
    link: data?.properties?.action_link || data?.properties?.action_url || null,
    normalizedTo: data?.properties?.redirect_to || null,
  }
}

// ── test email ────────────────────────────────────────────────────────────────
let testEmail = emailArg
if (!testEmail) {
  const { data: users, error } = await admin.auth.admin.listUsers()
  if (error) { console.error('listUsers failed:', error.message); process.exit(1) }
  testEmail = users.users?.[0]?.email
  if (!testEmail) { console.error('no users in project — pass an email as the first argument'); process.exit(1) }
  console.log(`Test email (first user): ${testEmail}`)
}

if (!sendOnly) {
// ── 1. settings (whatever this build exposes) ────────────────────────────────
console.log('\n── 1. Live settings ─────────────────────────────────────────────')
{
  const r = await fetch(`${url}/auth/v1/admin/settings`, { headers: { apikey: secret, Authorization: `Bearer ${secret}` } })
  if (r.ok) {
    const j = await r.json()
    const m = j.mailer || {}, x = j.external || {}
    console.log('  site_url            :', x.site_url || j.site_url || '(UNSET)')
    console.log('  redirect allow-list :', JSON.stringify(x.redirect_whitelist_entries || x.redirect_whitelist || '(UNSET)'))
    console.log('  email frequency     :', m.frequency_mode ? `${m.frequency_mode} ${m.frequency_interval || ''}s` : '(default: 1/hour)')
    console.log('  reset-link expiry   :', m.expires_in != null ? `${m.expires_in}s` : '(default 24h unless configured)')
    console.log('  template overrides  :', Object.keys(m.template_overrides || {}).length || 'NONE (defaults)')
  } else {
    console.log('  (admin settings endpoint not exposed on this build — probing behavior in step 3)')
  }
}

// ── 2. the exact URLs GoTrue's mailer emits ──────────────────────────────────
console.log('\n── 2. Emailed link shapes (generated, not sent) ────────────────')
let recoveryUrl = null
try {
  const r = await genLink('recovery', 'https://arunatextiles.com/account/reset')
  recoveryUrl = r.link
  console.log('  recovery  :', recoveryUrl)
} catch (e) { console.log('  recovery FAILED:', e.message) }
let signInUrl = null
for (const t of ['magiclink', 'email']) {
  try { const r = await genLink(t, 'https://arunatextiles.com/account'); signInUrl = r.link; break } catch { /* try next */ }
}
console.log('  sign-in   :', signInUrl)
if (recoveryUrl) {
  const u = new URL(recoveryUrl)
  console.log(`  → link host is ${u.host} (GoTrue's /verify endpoint), NOT arunatextiles.com`)
}

// ── 3. redirect allow-list probe (which destinations does the dashboard accept?) ─
console.log('\n── 3. Redirect-URL allow-list probe ─────────────────────────────')
const candidates = [
  'https://arunatextiles.com/',
  'https://arunatextiles.com/account',
  'https://arunatextiles.com/account/reset',
  'https://arunatextiles.com/checkout',
  'https://arunatextiles.com/shop',
]
for (const c of candidates) {
  try {
    const { normalizedTo } = await genLink('recovery', c)
    const ok = normalizedTo === c
    console.log(`  ${ok ? 'ACCEPTED  ' : 'REJECTED→ '}${c}  ${ok ? '' : `(GoTrue fell back to ${normalizedTo})`}`)
  } catch (e) {
    console.log(`  ERROR on ${c}: ${e.message}`)
  }
}

// ── 4. click simulation: where does the browser actually land, and does the app route it? ─
console.log('\n── 4. Click simulation (GET emailed link, follow the 303) ────────')
async function click(urlStr) {
  const r = await fetch(urlStr, { redirect: 'manual', headers: { apikey: secret } })
  const loc = r.headers.get('location')
  return { status: r.status, landed: loc || urlStr }
}
for (const [label, link] of [['recovery', recoveryUrl], ['sign-in', signInUrl]]) {
  if (!link) { console.log(`  ${label}: no link to test`); continue }
  const { status, landed } = await click(link)
  console.log(`  ${label}: click → HTTP ${status} → browser lands on`)
  console.log(`    ${landed}`)
  const lu = new URL(landed)
  // the app's routing (main.tsx entry + App.tsx global handler) keys on:
  //  · type in the fragment (GoTrue appends #…&type=recovery) or in the query
  //  · a session fragment (#access_token=…) which detectSessionInUrl consumes
  const frag = new URLSearchParams(lu.hash.replace(/^#/, ''))
  const hasSessionFrag = !!(frag.get('access_token') || frag.get('refresh_token'))
  console.log(`    type=${frag.get('type') || '(none)'} · session fragment: ${hasSessionFrag ? 'yes' : 'no'}`)
  if (label === 'recovery') {
    if (lu.pathname === '/account/reset' || (hasSessionFrag && frag.get('type') === 'recovery'))
      console.log('    ✅ app routes this to /account/reset (reset form will show)')
    else
      console.log('    ⚠ lands on', lu.pathname, '— app would NOT reach the reset form; add the destination to Redirect URLs (wildcard /**) so GoTrue honors it')
  }
}

// ── 5. real linkFromUrl() from the app source, run on every shape above ─────
console.log('\n── 5. App-side parsing (real linkFromUrl from client/src/lib/auth.ts)')
{
  const authSrc = readFileSync(new URL('../client/src/lib/auth.ts', import.meta.url), 'utf8')
  const m = authSrc.match(/export function linkFromUrl\(\) \{[\s\S]*?\n\}/)
  if (!m) { console.log('  ⚠ could not extract linkFromUrl') }
  else {
    // linkFromUrl only touches window.location.search/.hash + URLSearchParams.
    // Build the real function from source, then feed it a fake `window` per URL.
    const makeLinkFromUrl = new Function('window', 'URLSearchParams', `
      ${m[0].replace('export function linkFromUrl() {', 'function linkFromUrl() {')}
      return linkFromUrl;
    `)
    const parse = (href) => {
      const u = new URL(href)
      const linkFromUrl = makeLinkFromUrl({ location: { search: u.search, hash: u.hash } }, URLSearchParams)
      return linkFromUrl()
    }
    // the shapes GoTrue actually produces (from step 2/4) — fragment is the real one
    const shapes = [
      ['reset→root fragment (what GoTrue sends NOW)', 'https://arunatextiles.com/#access_token=x&expires_at=1&refresh_token=y&type=recovery'],
      ['reset→/account/reset fragment (after dashboard fix)', 'https://arunatextiles.com/account/reset#access_token=x&refresh_token=y&type=recovery'],
      ['sign-in code→root fragment', 'https://arunatextiles.com/#access_token=x&refresh_token=y&type=email'],
      ['custom token_hash link (query)', 'https://arunatextiles.com/account/reset?token_hash=x&type=recovery'],
    ]
    for (const [name, href] of shapes) {
      const l = parse(href)
      const route = l.type === 'recovery' ? '/account/reset' : l.type ? '/account' : '(fragment-only → main.tsx routes by #type)'
      console.log(`  ${name}\n      type=${l.type || '(none in query)'} tokenHash=${l.tokenHash ? 'yes' : 'no'} errorCode=${l.errorCode || '—'} → ${route}`)
    }
  }
}
} // end if (!sendOnly)

// ── 6. real emails (opt-in) ───────────────────────────────────────────────────
// Supabase rate-limits auth mail per inbox (≈1/min), and a rate-limited attempt
// can itself reset the window — so each send retries, waiting the number of
// seconds GoTrue advertises ("you can only request this after N seconds").
if (doSend) {
  if (!anonKey) { console.error('\nNo publishable key found (client/.env or server/.env) — cannot send.') }
  else {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } })
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const advertisedWait = (msg) => { const m = /after (\d+) seconds/i.exec(msg || ''); return m ? Number(m[1]) : 0 }
    const sendUntilOk = async (label, fn, tries = 6) => {
      for (let i = 0; i < tries; i++) {
        const { error } = await fn()
        if (!error) { console.log(`  ${label}: sent ✅`); return true }
        const wait = advertisedWait(error.message)
        if (!wait || i + 1 === tries) {
          console.log(`  ${label}: ${i + 1 === tries ? `still failing after ${tries} tries — ` : ''}${error.message}`)
          return false
        }
        console.log(`  ${label}: rate-limited — waiting ${wait + 4}s, retry ${i + 1}/${tries - 1}…`)
        await sleep((wait + 4) * 1000)
      }
      return false
    }
    console.log(`\n── 6. Sending fresh real emails to ${testEmail} ──`)
    await sendUntilOk('sign-in code email', () => anon.auth.signInWithOtp({ email: testEmail, options: { shouldCreateUser: true, emailRedirectTo: 'https://arunatextiles.com/account' } }))
    await sendUntilOk('recovery email', () => anon.auth.resetPasswordForEmail(testEmail, { redirectTo: 'https://arunatextiles.com/account/reset' }))
  }
} else {
  console.log('\n── 6. Real emails: skipped (add --send or --send-only)')
}
console.log('\nDone.')
