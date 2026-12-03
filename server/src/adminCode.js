// Admin sign-in, step 2 — a one-time 6-digit code emailed through Brevo after the password
// (db/010_admin_login_code.sql). Same design as the Kridhya reference:
//   - the code is tied to THIS sign-in session (session_id inside the user's Supabase token),
//   - stored only as a salted SHA-256 hash, expires after 10 minutes, allows 5 tries,
//   - a new code can be requested at most every 45 seconds,
//   - a verified session is valid for 12 hours; public.is_admin() (used by every admin RLS
//     policy) and verifiedAdmin() (used by /api/admin/*) both require it.
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { config, mailLive } from './config.js'
import { currentUser, insert, remove, rpc, select, update } from './db.js'
import { adminCodeEmail, adminResetEmail, sendEmail } from './email.js'

const CODE_MINUTES = 10
const MAX_TRIES = 5
const RESEND_SECONDS = 45
export const ADMIN_SESSION_HOURS = 12

export class CodeError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

const hash = (code, sessionId) => createHash('sha256').update(`${config.supabaseSecret}:${sessionId}:${code}`).digest('hex')
const mask = (email) => email.replace(/^(.{2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`)

const tokenOf = (request) => (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')

// session_id claim of an access token that currentUser() has ALREADY verified with Supabase Auth
function sessionIdOf(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id || ''
  } catch {
    return ''
  }
}

// The signed-in user (verified with Supabase Auth), their session id, and whether they are listed as admin.
async function who(request) {
  const user = await currentUser(request)
  if (!user) throw new CodeError('Please sign in again.', 401)
  const sessionId = sessionIdOf(tokenOf(request))
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new CodeError('Please sign in again.', 401)
  const listed = (await select(`admins?user_id=eq.${encodeURIComponent(user.id)}&select=user_id`)).length > 0
  if (!listed) throw new CodeError('This account is not an admin.', 403)
  return { user, sessionId }
}

export async function sendCode(request) {
  const { user, sessionId } = await who(request)
  if (!mailLive()) throw new CodeError('Email sending is not set up (BREVO_API_KEY / MAIL_FROM_EMAIL), so the sign-in code cannot be sent.', 503)
  const [prev] = await select(`admin_login_codes?session_id=eq.${sessionId}&select=sent_at`)
  if (prev && Date.now() - new Date(prev.sent_at).getTime() < RESEND_SECONDS * 1000)
    throw new CodeError(`A code was just sent. Please wait ${RESEND_SECONDS} seconds before asking for a new one.`, 429)
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await insert('admin_login_codes', {
    session_id: sessionId, user_id: user.id, code_hash: hash(code, sessionId), attempts: 0,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(), sent_at: new Date().toISOString(),
  }, { upsert: true })
  const { subject, html } = adminCodeEmail(code, CODE_MINUTES)
  try {
    await sendEmail({ to: user.email, subject, html })
  } catch (e) {
    throw new CodeError(`The code email could not be sent (${e.message}).`, 502)
  }
  return { sent: true, to: mask(user.email) }
}

export async function verifyCode(request, code) {
  const { user, sessionId } = await who(request)
  const clean = String(code || '').replace(/\D/g, '')
  const [row] = await select(`admin_login_codes?session_id=eq.${sessionId}&select=*`)
  if (!row) throw new CodeError('No code is waiting for this sign-in. Please send a new code.')
  if (new Date(row.expires_at).getTime() < Date.now()) throw new CodeError('This code has expired. Please send a new code.')
  if (row.attempts >= MAX_TRIES) throw new CodeError('Too many wrong codes. Please sign in again.')
  const a = Buffer.from(hash(clean, sessionId))
  const b = Buffer.from(row.code_hash)
  if (clean.length !== 6 || a.length !== b.length || !timingSafeEqual(a, b)) {
    await update('admin_login_codes', `session_id=eq.${sessionId}`, { attempts: row.attempts + 1 })
    const left = MAX_TRIES - row.attempts - 1
    throw new CodeError(left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Please sign in again.')
  }
  await insert('admin_verified_sessions', { session_id: sessionId, user_id: user.id, verified_at: new Date().toISOString() }, { upsert: true })
  await remove('admin_login_codes', `session_id=eq.${sessionId}`)
  return { verified: true, email: user.email }
}

// Admin status for the dashboard: { admin: listed?, verified: code entered for this session? }
export async function adminStatus(request) {
  try {
    const { user, sessionId } = await who(request)
    return { admin: true, verified: await isVerified(user.id, sessionId), email: user.email }
  } catch (e) {
    return { admin: false, verified: false, error: e.message }
  }
}

async function isVerified(userId, sessionId) {
  const since = new Date(Date.now() - ADMIN_SESSION_HOURS * 3600_000).toISOString()
  const rows = await select(`admin_verified_sessions?session_id=eq.${sessionId}&user_id=eq.${userId}&verified_at=gt.${since}&select=session_id`)
  return rows.length > 0
}

// For server routes: an admin whose current sign-in session passed the code check (last 12 hours).
export async function verifiedAdmin(request) {
  try {
    const { user, sessionId } = await who(request)
    return (await isVerified(user.id, sessionId)) ? user : null
  } catch {
    return null
  }
}

// Sign-out: forget this session's verification so the token can't be reused for admin.
export async function endSession(request) {
  const sessionId = sessionIdOf(tokenOf(request))
  if (/^[0-9a-f-]{36}$/i.test(sessionId)) {
    await remove('admin_verified_sessions', `session_id=eq.${sessionId}`).catch(() => {})
    await remove('admin_login_codes', `session_id=eq.${sessionId}`).catch(() => {})
  }
  return { ok: true }
}

// ─────────── forgot password (no session needed) ───────────
// 1. forgotPassword(email): if the email belongs to an admin, email a 6-digit reset code (Brevo).
//    The answer is identical either way, so the form can't be used to discover admin emails.
// 2. resetPassword(email, code, password): checks the code (hash, 10 min, 5 tries), sets the new
//    password through the Supabase Auth admin API, and ends every verified admin session of
//    that account — the admin then signs in again with the new password + an emailed code.
const RESET_SENT = { sent: true, message: 'If that email belongs to an admin, a reset code is on its way. It expires in 10 minutes.' }
const cleanEmail = (e) => String(e || '').trim().toLowerCase()
const resetHash = (code, email) => createHash('sha256').update(`${config.supabaseSecret}:reset:${email}:${code}`).digest('hex')

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters for an admin password.'
  if (pw.length > 72) return 'Use at most 72 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.'
  if (/^(password|12345678|qwerty|aruna)/i.test(pw)) return 'That password is too easy to guess.'
  return ''
}

async function adminByEmail(email) {
  const rows = await rpc('admin_user_by_email', { p_email: email }).catch(() => null)
  const r = Array.isArray(rows) ? rows[0] : rows
  return r?.user_id ? { id: r.user_id, email: r.email } : null
}

export async function forgotPassword(email) {
  const e = cleanEmail(email)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new CodeError('Enter a valid email address.')
  if (!mailLive()) throw new CodeError('Email sending is not set up (BREVO_API_KEY / MAIL_FROM_EMAIL), so a reset code cannot be sent.', 503)
  const user = await adminByEmail(e)
  if (!user) return RESET_SENT
  const [prev] = await select(`admin_reset_codes?email=eq.${encodeURIComponent(e)}&select=sent_at`)
  if (prev && Date.now() - new Date(prev.sent_at).getTime() < RESEND_SECONDS * 1000) return RESET_SENT
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await insert('admin_reset_codes', {
    email: e, user_id: user.id, code_hash: resetHash(code, e), attempts: 0,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(), sent_at: new Date().toISOString(),
  }, { upsert: true })
  const { subject, html } = adminResetEmail(code, CODE_MINUTES)
  try {
    await sendEmail({ to: user.email, subject, html })
  } catch (err) {
    console.error('[admin reset] email failed', err.message)
  }
  return RESET_SENT
}

export async function resetPassword(email, code, password) {
  const e = cleanEmail(email)
  const problem = passwordProblem(password)
  if (problem) throw new CodeError(problem)
  const clean = String(code || '').replace(/\D/g, '')
  const [row] = await select(`admin_reset_codes?email=eq.${encodeURIComponent(e)}&select=*`)
  const fail = 'That code is wrong or has expired. Request a new code.'
  if (!row || new Date(row.expires_at).getTime() < Date.now()) throw new CodeError(fail)
  if (row.attempts >= MAX_TRIES) throw new CodeError('Too many wrong codes. Request a new code.')
  const a = Buffer.from(resetHash(clean, e))
  const b = Buffer.from(row.code_hash)
  if (clean.length !== 6 || a.length !== b.length || !timingSafeEqual(a, b)) {
    await update('admin_reset_codes', `email=eq.${encodeURIComponent(e)}`, { attempts: row.attempts + 1 })
    const left = MAX_TRIES - row.attempts - 1
    throw new CodeError(left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Request a new code.')
  }
  // still an admin? (could have been removed since the code was sent)
  const user = await adminByEmail(e)
  if (!user || user.id !== row.user_id) throw new CodeError(fail)
  const res = await fetch(`${config.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
    method: 'PUT',
    headers: { apikey: config.supabaseSecret, ...(config.supabaseSecret.startsWith('eyJ') ? { Authorization: `Bearer ${config.supabaseSecret}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const msg = body.msg || body.message || body.error_description || ''
    throw new CodeError(/weak|pwned|leak/i.test(msg) ? 'Please choose a stronger password — this one appears in known data leaks.' : `Could not update the password (${msg || res.status}).`)
  }
  await remove('admin_reset_codes', `email=eq.${encodeURIComponent(e)}`)
  await remove('admin_verified_sessions', `user_id=eq.${user.id}`).catch(() => {})
  await remove('admin_login_codes', `user_id=eq.${user.id}`).catch(() => {})
  return { ok: true, message: 'Password changed. Sign in with your new password.' }
}
