// Apply the Supabase auth settings the dashboard normally edits, via the service key:
//   • Site URL → https://arunatextiles.com
//   • Redirect-URL allow-list + the /** wildcards (so GoTrue stops rewriting
//     sub-path destinations back to the site root — the "link lands on home" bug)
//   • Email templates → "Sign in" shows the 6-digit code ({{ .Token }}) and a
//     token_hash link the app verifies; "Reset password" points straight at
//     /account/reset; "Confirm signup" likewise.
//
// Reads current values first (GET /auth/v1/settings), merges, writes
// (POST or PATCH /auth/v1/admin/config), then re-reads to confirm.
// The service key is read from server/.env and is never printed.
//
// Usage:  node scripts/apply-auth-config.mjs            (dry-run: add --dry)

import { readFileSync } from 'node:fs'

const envLines = readFileSync(new URL('../server/.env', import.meta.url), 'utf8').split('\n')
const getEnv = (k) => envLines.map((l) => l.trim()).find((l) => l.startsWith(`${k} =`) || l.startsWith(`${k}=`))?.split('=').slice(1).join('=').trim()
const url = (getEnv('SUPABASE_URL') || 'https://bdkvobfwmcdfngwzsjqm.supabase.co').replace(/\/$/, '')
const secret = getEnv('SUPABASE_SECRET_KEY')
if (!secret) { console.error('SUPABASE_SECRET_KEY not found in server/.env'); process.exit(1) }
const dry = process.argv.includes('--dry')
const H = { apikey: secret, Authorization: `Bearer ${secret}`, 'content-type': 'application/json' }

const SITE = 'https://arunatextiles.com'
const WILDCARDS = [`${SITE}/**`, 'http://localhost:5173/**']

// GoTrue mailer templates are Go text/template bodies; {{ .Token }}, {{ .TokenHash }},
// {{ .SiteURL }}, {{ .ExpiryTimeInMinutes }} are the vars the dashboard exposes.
const signInBody =
  `Hi {{ .Email }},\n` +
  `\n` +
  `Use this code to sign in to Aruna Textiles:\n` +
  `\n` +
  `    {{ .Token }}\n` +
  `\n` +
  `It expires in {{ .ExpiryTimeInMinutes }} minutes and can only be used once.\n` +
  `\n` +
  `Or sign in with this link:\n` +
  `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email\n` +
  `\n` +
  `If you didn't ask for this, you can safely ignore this email.\n`

const resetBody =
  `Hi {{ .Email }},\n` +
  `\n` +
  `Set a new password for your Aruna Textiles account:\n` +
  `\n` +
  `{{ .SiteURL }}/account/reset?token_hash={{ .TokenHash }}&type=recovery\n` +
  `\n` +
  `This link expires in {{ .ExpiryTimeInMinutes }} minutes and can only be used once. If you didn't request this, ignore this email — your password has not changed.\n`

const signupBody =
  `Hi {{ .Email }},\n` +
  `\n` +
  `Confirm your email to finish creating your Aruna Textiles account:\n` +
  `\n` +
  `{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=signup\n`

// ── 1. read current config ─────────────────────────────────────────────────────
console.log('── 1. Reading live config (GET /auth/v1/settings) ──────────────────')
const rs = await fetch(`${url}/auth/v1/settings`, { headers: H })
if (!rs.ok) {
  console.error(`  settings read failed: HTTP ${rs.status} ${rs.statusText}`)
  console.error('  This build hides the config API — use the dashboard steps in README ("Auth emails" section).')
  process.exit(2)
}
const cur = await rs.json()
const curWhitelist = cur?.external?.redirect_whitelist_entries || cur?.external?.redirect_whitelist || []
const curTemplates = cur?.mailer?.templates || {}
console.log(`  site_url now           : ${cur?.site_url || '(UNSET)'}`)
console.log(`  redirect whitelist now : ${JSON.stringify(curWhitelist)}`)
console.log(`  mailer templates now   : ${Object.keys(curTemplates).join(', ') || '(defaults)'}`)

// Map template keys from whatever this build uses.
const keyFor = (re, fallback) => Object.keys(curTemplates).find((k) => re.test(k)) || fallback
const signInKey = keyFor(/sign[_-]?in|magic|^\W*email$/i, 'magic_link')
const resetKey = keyFor(/reset|recover/i, 'recovery')
const signupKey = keyFor(/signup|confirm/i, 'signup')

// ── 2. compose the update ─────────────────────────────────────────────────────
const templates = {
  ...curTemplates,
  [signInKey]: { subject: 'Sign in to Aruna Textiles', body: signInBody },
  [resetKey]: { subject: 'Reset your Aruna Textiles password', body: resetBody },
  [signupKey]: { subject: 'Confirm your Aruna Textiles account', body: signupBody },
}
const whitelist = [...new Set([...curWhitelist, ...WILDCARDS])]
const patch = {
  site_url: SITE,
  external: { redirect_whitelist: whitelist },
  mailer: { templates },
}

console.log('\n── 2. Planned update ────────────────────────────────────────────────')
console.log(`  site_url            → ${SITE}`)
console.log(`  redirect whitelist  → ${JSON.stringify(whitelist)}`)
console.log(`  templates           → sign-in(${signInKey}) shows the 6-digit code + token_hash link`)
console.log(`                        reset(${resetKey}) → ${SITE}/account/reset?token_hash=…`)
console.log(`                        signup(${signupKey}) → ${SITE}/account?token_hash=…`)

if (dry) { console.log('\n--dry: not writing.'); process.exit(0) }

// ── 3. write (newer GoTrue: POST; older: PATCH) ───────────────────────────────
let wrote = false
for (const method of ['POST', 'PATCH']) {
  const rw = await fetch(`${url}/auth/v1/admin/config`, { method, headers: H, body: JSON.stringify(patch) })
  const text = await rw.text().catch(() => '')
  if (rw.ok) {
    console.log(`\n── 3. Wrote config via ${method} /auth/v1/admin/config → HTTP ${rw.status} ──`)
    wrote = true
    break
  }
  console.log(`  ${method} /auth/v1/admin/config → HTTP ${rw.status}: ${text.slice(0, 160)}`)
}
if (!wrote) {
  console.log('\n⚠ Config write not accepted on this build — set the values in the Supabase dashboard (Auth → URLs / Auth → Email Templates) using the exact values above, then re-run scripts/e2e-auth-test.mjs.')
  process.exit(3)
}

// ── 4. confirm by re-reading ───────────────────────────────────────────────────
const rs2 = await fetch(`${url}/auth/v1/settings`, { headers: H })
if (rs2.ok) {
  const c2 = await rs2.json()
  const wl2 = c2?.external?.redirect_whitelist_entries || c2?.external?.redirect_whitelist || []
  const t2 = c2?.mailer?.templates || {}
  console.log('\n── 4. Confirmed live after write ─────────────────────────────────')
  console.log(`  site_url : ${c2?.site_url || '(UNSET)'}`)
  console.log(`  wildcard accepted (${SITE}/**): ${JSON.stringify(wl2).includes(`${SITE}/**`) ? 'yes ✅' : 'NO ⚠'}`)
  console.log(`  sign-in template shows {{ .Token }}  code : ${/{{\s*\.Token\s*}}/.test(t2[signInKey]?.body || '') ? 'yes ✅' : 'no ⚠'}`)
  console.log(`  reset template → /account/reset            : ${/\/account\/reset\?token_hash/.test(t2[resetKey]?.body || '') ? 'yes ✅' : 'no ⚠'}`)
} else {
  console.log(`\n  (re-read HTTP ${rs2.status} — verify the values in the dashboard)`)
}

console.log('\nNext: `node scripts/e2e-auth-test.mjs` to re-probe the allow-list, and add --send with ARUNA_ANON_KEY to email a fresh sign-in code + reset link for a real click-through.')
