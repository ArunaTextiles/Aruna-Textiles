// "Return to where you left off."
//
// When a shopper is asked to sign in / sign up / verify / reset while in the middle of
// something (the checkout gate, a protected route, …), the page they were actually
// trying to reach is remembered here. After authentication completes we hand that page
// back to them — even when they completed auth by clicking an email link that bounced
// them to the site root.
//
// It lives in localStorage (not sessionStorage) on purpose: the sign-in link is often
// clicked in a fresh tab or on another device's browser, and a new tab of the same
// profile shares localStorage but not sessionStorage.
//
// A remembered destination expires after 30 minutes (spec edge case: "user closes and
// reopens the browser during authentication" — a stale destination from an abandoned
// flow must not misdirect an unrelated, later sign-in). It is also cleared the moment
// it is consumed, so a value can never outlive the sign-in that uses it.

const KEY = 'aruna-return-to'
const TTL_MS = 30 * 60 * 1000 // 30 minutes

/** Every redirect target must be a same-origin internal path — never a full URL or
 *  protocol-relative `//host` — so a tampered value can't become an open redirect. */
const isSafePath = (p: unknown): p is string =>
  typeof p === 'string' && p.startsWith('/') && !p.startsWith('//')

function readStored(): string | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const { path, ts } = JSON.parse(raw)
    if (!isSafePath(path)) return null
    if (typeof ts !== 'number' || Date.now() - ts > TTL_MS) {
      localStorage.removeItem(KEY) // expired — an abandoned flow's value is worthless
      return null
    }
    return path
  } catch {
    return null // corrupt / blocked storage → treat as no remembered page
  }
}

/**
 * Remember the page the shopper was on when auth became required. If the current
 * URL carries a validated `?next=` param, that (decoded) target is the intent —
 * remembering it instead of `/account?next=…` keeps the stored destination clean.
 * Most-recent gate wins (within the 30-minute window), so a value from an earlier
 * abandoned flow is always replaced by a newer one.
 */
export function rememberDestination(to?: string) {
  // A flow param (e.g. ?passwordReset=success after a reset bounced the user to the
  // sign-in page) means the original destination was ALREADY stored by the gate that
  // started the flow — don't overwrite it with the current (sign-in) page.
  if (to === undefined) {
    const flowParam = new URLSearchParams(window.location.search).get('passwordReset')
    if (flowParam && readStored()) return
  }
  const target = to !== undefined ? to : nextFromUrl() || cleanPagePath()
  if (!isSafePath(target)) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ path: target, ts: Date.now() }))
  } catch {
    /* storage blocked (private mode, full) — the in-page flows still work, only the
       cross-tab link forward is lost */
  }
}

// The current page, with auth-flow params stripped (a stored destination that still
// carries ?passwordReset=… or ?token_hash=… would re-trigger sign-in notices later).
function cleanPagePath(): string {
  const u = new URL(window.location.href)
  ;['next', 'passwordReset', 'token_hash', 'type', 'code', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k))
  return u.pathname + (u.search || '')
}

/** Read the remembered page WITHOUT clearing it (null when absent or expired). */
export function peekDestination(): string | null {
  return readStored()
}

/** Clear a remembered page. */
export function clearDestination() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/**
 * The `?next=` param on the sign-in page (/account?next=%2Fshop%3Fcat%3DPitloom) —
 * the spec's "redirect to /login?next=… then back to the original page" pattern.
 * Validated: only same-origin internal paths are honoured; anything else (including
 * external URLs) is silently ignored.
 */
export function nextFromUrl(): string | null {
  try {
    const next = new URLSearchParams(window.location.search).get('next')
    return isSafePath(next) ? next : null
  } catch {
    return null
  }
}

/**
 * After a successful sign-in, move to the page the shopper originally wanted.
 * Priority: the validated `?next=` param, then the remembered (unexpired) page.
 * Does nothing when there is no pending destination, or when they're already on it.
 * `navigate` is the react-router navigate function.
 */
export function forwardIfPending(navigate: (to: string, opts?: { replace?: boolean }) => void) {
  const dest = nextFromUrl() || peekDestination()
  clearDestination()
  if (!dest) return
  const here = window.location.pathname + window.location.search
  if (dest === here) return
  navigate(dest, { replace: true })
}
