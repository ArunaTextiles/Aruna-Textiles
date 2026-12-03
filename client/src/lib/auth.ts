// Customer authentication — Supabase Auth, same design as the Kridhya reference:
//   • email + 6-digit one-time code (passwordless), or
//   • email + password (sign-up confirmed by email; forgot-password by email link).
// All auth emails are sent by Supabase through Brevo SMTP with Aruna's own templates
// (db/email-templates/*.html — see README "Authentication"). Those templates use
// ?token_hash=… links that this page verifies itself, so they work in any browser or
// device and email-scanner pre-fetches can't use them up.
//
// Admins use the same Supabase login plus a second step (a code emailed via the Brevo API);
// see lib/adminAuth.ts and server/src/adminCode.js.
import { hasSupabase, supabase, hadSession } from './supabase'

export { hadSession }

// Fixed, allow-listed landing pages for emailed links (Supabase > Authentication > URL
// Configuration > Redirect URLs must include <site>/account and <site>/account/reset).
const ACCOUNT_URL = () => `${window.location.origin}/account`
const RESET_URL = () => `${window.location.origin}/account/reset`

export async function getUser() {
  if (!hasSupabase) return null
  const { data } = await supabase().auth.getSession()
  return data.session?.user || null
}

// ── passwordless: email a 6-digit code ──
export async function sendCode(email: string) {
  const { error } = await supabase().auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: true, emailRedirectTo: ACCOUNT_URL() },
  })
  if (error) throw new Error(friendly(error.message))
}

export async function verifyCode(email: string, code: string) {
  const { data, error } = await supabase().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.replace(/\D/g, ''), type: 'email' })
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? 'That code is wrong or has expired. Check the latest email, or send a new code.' : friendly(error.message))
  return data.user
}

// ── email + password ──
// Also set Supabase > Authentication > Providers > Email: minimum length 8, leaked-password protection on.
export function passwordProblem(pw: string) {
  if (pw.length < 8) return 'Use at least 8 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.'
  if (/^(password|12345678|qwerty)/i.test(pw)) return 'That password is too easy to guess.'
  return ''
}

export async function signUp({ name, email, password }: { name: string; email: string; password: string }) {
  const { data, error } = await supabase().auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: { full_name: name.trim() }, emailRedirectTo: ACCOUNT_URL() },
  })
  if (error) throw new Error(friendly(error.message))
  // Supabase hides "already registered" for privacy: an existing email returns a user with no identities.
  if (data.user && !data.user.identities?.length) throw new Error(friendly('already registered'))
  return { user: data.session ? data.user : null, needsConfirmation: !data.session }
}

export async function signInWithPassword(email: string, password: string) {
  const { data, error } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) throw new Error(friendly(error.message))
  return data.user
}

export async function resendConfirmation(email: string) {
  const { error } = await supabase().auth.resend({ type: 'signup', email: email.trim().toLowerCase(), options: { emailRedirectTo: ACCOUNT_URL() } })
  if (error) throw new Error(friendly(error.message))
}

export async function sendPasswordReset(email: string) {
  const { error } = await supabase().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: RESET_URL() })
  if (error) throw new Error(friendly(error.message))
}

export async function setNewPassword(password: string) {
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const { error } = await supabase().auth.updateUser({ password })
  if (error) throw new Error(friendly(error.message))
}

export async function saveUserName(name: string) {
  const { error } = await supabase().auth.updateUser({ data: { full_name: name.trim() } })
  if (error) throw new Error(friendly(error.message))
}

// ── emailed links: ?token_hash=…&type=… (our templates) or the same in the #fragment ──
export function linkFromUrl() {
  const q = new URLSearchParams(window.location.search)
  const h = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''))
  return {
    tokenHash: q.get('token_hash') || h.get('token_hash'),
    type: q.get('type') || h.get('type'),
    errorCode: q.get('error_code') || h.get('error_code'),
    errorText: q.get('error_description') || h.get('error_description'),
  }
}

type LinkType = 'signup' | 'email' | 'magiclink' | 'recovery' | 'invite' | 'email_change'

export async function verifyEmailLink(tokenHash: string, type: string) {
  const { data, error } = await supabase().auth.verifyOtp({ token_hash: tokenHash, type: type as LinkType })
  if (error) throw new Error(/expired|invalid|not found/i.test(error.message) ? 'This link has expired or was already used. Please request a new one.' : friendly(error.message))
  // tidy the address bar so a refresh doesn't try the used token again
  window.history.replaceState(null, '', window.location.pathname)
  return data.user
}

// fires when the visitor arrives from a reset-password email
export function onPasswordRecovery(cb: () => void) {
  if (!hasSupabase) return () => {}
  const { data } = supabase().auth.onAuthStateChange((e) => e === 'PASSWORD_RECOVERY' && cb())
  return () => data.subscription.unsubscribe()
}

export async function signOut() {
  if (!hasSupabase) return
  await supabase().auth.signOut()
}

export async function accessToken() {
  if (!hasSupabase) return ''
  const { data } = await supabase().auth.getSession()
  return data.session?.access_token || ''
}

function friendly(m = '') {
  if (/invalid login/i.test(m)) return 'We couldn’t sign you in with that email and password.'
  if (/error sending|smtp/i.test(m)) return 'We couldn’t send the email just now. Please try again in a few minutes, or message us on WhatsApp.'
  if (/not confirmed/i.test(m)) return 'Please confirm your email first — check your inbox for our email (or send it again below).'
  if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Sign in instead, or reset your password.'
  if (/email rate limit/i.test(m)) return 'We’ve sent several emails recently, so sending is paused for a while. Use the newest email you received (check spam too), or try again later.'
  const wait = /after (\d+) seconds?/i.exec(m)
  if (wait) return `For security, please wait ${wait[1]} seconds before asking again.`
  if (/rate|too many/i.test(m)) return 'Too many attempts — please wait a few minutes and try again.'
  if (/weak|pwned|leaked/i.test(m)) return 'Please choose a stronger password — this one appears in known data leaks.'
  return m
}
