// Customer authentication (email + password, one-time code, magic links) on Supabase Auth.
// @supabase/supabase-js is loaded lazily via lib/supabase so first-time shop visitors stay light.
import { hasSupabase, supabase, hadSession } from './supabase'

// Was someone signed in on this device before? (lets us skip the auth library for new visitors)
export { hadSession }

export async function getUser() {
  if (!hasSupabase) return null
  const sb = supabase()
  const { data } = await sb.auth.getSession()
  return data.session?.user || null
}

// Step 1: email a 6-digit one-time code to the shopper.
//
// The code is the primary sign-in path (they type it in the "Enter code" box). The
// email ALSO carries a sign-in link — that link's target is `emailRedirectTo`, which we
// point at the page they're on (currentUrl()), NOT the site home. So even if they tap the
// link instead of typing the code, they come back to where they were, not the homepage.
//
// NOTE: Supabase shows the 6-digit code in the email only if the project's "Sign In" email
// template includes {{ .Token }}. The default template renders just the link — that's why
// "I only get a link, no code." Add the code to the template (see README §Auth emails):
//     {{ .Token }}
// See `db/006_customer_bag.sql` + README for the full email-template snippet.
export async function sendCode(email: string) {
  const sb = supabase()
  const { error } = await withRedirectFallback((redirect) =>
    sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: redirect } }),
  )
  if (error) throw new Error(friendly(error.message))
}

// Step 2: check the code they typed.
export async function verifyCode(email: string, code: string) {
  const sb = supabase()
  const { data, error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? 'That code is wrong or has expired. Check the latest email, or send a new code.' : error.message)
  return data.user
}

// ── email + password ──
export function passwordProblem(pw: string) {
  if (pw.length < 8) return 'Use at least 8 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.'
  if (/^(password|12345678|qwerty)/i.test(pw)) return 'That password is too easy to guess.'
  return ''
}

const friendly = (m = '') =>
  /invalid login/i.test(m) ? 'We couldn’t sign you in with that email and password.'
    : /error sending/i.test(m) ? 'We couldn’t send the email just now. Please try again in a few minutes.'
      : /not confirmed/i.test(m) ? 'Please confirm your email first — check your inbox for our link (or send it again below).'
        : /already registered|already exists/i.test(m) ? 'An account with this email already exists. Sign in instead, or reset your password.'
          : /email rate limit/i.test(m) ? 'We’ve sent several emails recently, so sending is paused for a while. Use the newest email you already received, or try again later.'
            : /after (\d+) seconds?/i.test(m) ? `For security, please wait ${/after (\d+) seconds?/.exec(m)![1]} seconds before asking again.`
              : /rate|too many/i.test(m) ? 'Too many attempts — please wait a few minutes and try again.'
                : /weak|pwned|leaked/i.test(m) ? 'Please choose a stronger password — this one appears in known data leaks.'
                  : m

// Where a confirmation/magic link should bring the user back to: the page they were
// on when they started the flow. Strip the hash (section anchors don't belong in
// emailed links) and any leftover auth params, so a "send a fresh link" from a
// page that still shows an old link's ?token_hash=… never chains one token into
// another.
const currentUrl = () => {
  const u = new URL(window.location.href)
  u.hash = ''
  ;['token_hash', 'type', 'code', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k))
  return u.toString()
}

// Supabase validates every emailed link destination against the dashboard's
// configured Redirect URLs (Authentication → URLs). The ideal target is the exact
// page the user is on (currentUrl()); if that path isn't in the allow-list, retry
// once with the bare origin — the destination layer (lib/destination.ts) still
// carries the user forward to the page they were on, so this only changes where
// the link lands, never where they end up. (README "Auth emails" section.)
async function withRedirectFallback<T>(fn: (redirect: string) => Promise<{ data: T; error: { message?: string } | null }>) {
  const first = await fn(currentUrl())
  if (!first.error || !/invalid redirect/i.test(first.error.message || '')) return first
  return fn(window.location.origin)
}

export async function signUp({ name, email, password }: { name: string; email: string; password: string }) {
  const sb = supabase()
  const { data, error } = await withRedirectFallback((redirect) =>
    sb.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: name.trim() }, emailRedirectTo: redirect },
    }),
  )
  if (error) throw new Error(friendly(error.message))
  // email confirmation on: no session until they click the link. (Supabase hides "already registered"
  // for privacy: an existing email returns a user with no identities.)
  if (data.user && !data.user.identities?.length) throw new Error(friendly('already registered'))
  return { user: data.session ? data.user : null, needsConfirmation: !data.session }
}

export async function signInWithPassword(email: string, password: string) {
  const sb = supabase()
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(friendly(error.message))
  return data.user
}

export async function resendConfirmation(email: string) {
  const sb = supabase()
  const { error } = await withRedirectFallback((redirect) =>
    sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirect } }),
  )
  if (error) throw new Error(friendly(error.message))
}

// Forgot-password email. The reset link's destination is currentUrl() — the page the user
// is actually on when they tap "Forgot password" — NOT a hardcoded /account/reset. Clicking
// the email returns them to that exact page, where the global recovery-link handler in
// App.tsx hands the token to the reset flow. (The Supabase dashboard template must use
// {{ .RecoveryURL }} / token_hash — see the README "Auth emails" section.)
export async function sendPasswordReset(email: string) {
  const sb = supabase()
  const { error } = await withRedirectFallback((redirect) =>
    sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect }),
  )
  if (error) throw new Error(friendly(error.message))
}

export async function setNewPassword(password: string) {
  const sb = supabase()
  const { error } = await sb.auth.updateUser({ password })
  if (error) throw new Error(friendly(error.message))
}

// Email links (reset password, confirm signup, magic link) use ?token_hash=…&type=… — verified here so
// they work in any browser/device, and scanners that pre-open links can't use them (they don't run this).
// Supabase's DEFAULT templates ship the same params in the URL HASH (#/type=recovery&token_hash=…)
// for the implicit flow — so read BOTH the query string and the hash fragment. Without the
// hash read, a click on the default link lands on "/" (the SPA ignores the hash) with no
// auth happening: the classic "clicking the reset link sends me home" bug.
export function linkFromUrl() {
  const q = new URLSearchParams(window.location.search)
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return {
    tokenHash: q.get('token_hash') || h.get('token_hash'),
    type: q.get('type') || h.get('type'),
    errorCode: q.get('error_code') || h.get('error_code'),
    errorText: q.get('error_description') || h.get('error_description'),
  }
}

export async function verifyEmailLink(tokenHash: string, type: string) {
  const sb = supabase()
  const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) throw new Error(/expired|invalid|not found/i.test(error.message) ? 'This link has expired or was already used.' : error.message)
  window.history.replaceState(null, '', window.location.pathname)
  return data.user
}

// fires a callback when the visitor arrives from a reset-password email (PASSWORD_RECOVERY),
// matching the Kridhya pattern so a PKCE recovery link that sets up the session on its own is caught.
export function onPasswordRecovery(cb: () => void) {
  if (!hasSupabase) return () => {}
  const sb = supabase()
  const { data } = sb.auth.onAuthStateChange((e) => e === 'PASSWORD_RECOVERY' && cb())
  return () => data.subscription.unsubscribe()
}

export async function signOut() {
  const sb = supabase()
  await sb.auth.signOut()
}

// Save the customer's display name so it shows in the account page / order emails.
export async function saveUserName(name: string) {
  const sb = supabase()
  const { error } = await sb.auth.updateUser({ data: { full_name: name.trim() } })
  if (error) throw new Error(error.message)
}

export async function accessToken() {
  const sb = supabase()
  const { data } = await sb.auth.getSession()
  return data.session?.access_token || ''
}
