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
// profile shares localStorage but not sessionStorage. It is cleared the moment it is
// consumed so a stale destination can't fire on an unrelated, later sign-in.

const KEY = 'aruna-return-to'

/** Remember the page the shopper was on when auth became required. Defaults to the current page. */
export function rememberDestination(to?: string) {
  const target = to || window.location.pathname + window.location.search
  if (!target.startsWith('/')) return
  try {
    localStorage.setItem(KEY, target)
  } catch {
    /* storage blocked (private mode, full) — the in-page flows still work, only the
       cross-tab link forward is lost */
  }
}

/** Read the remembered page WITHOUT clearing it. */
export function peekDestination(): string | null {
  let d: string | null = null
  try {
    d = localStorage.getItem(KEY)
  } catch {
    return null
  }
  // Only ever return a same-origin relative path — never a full URL, so this can't
  // be turned into an open-redirect by a tampered value.
  if (!d || !d.startsWith('/') || d.startsWith('//')) return null
  return d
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
 * After a successful sign-in, move to the page the shopper originally wanted.
 * Does nothing when there is no remembered page, or when they're already on it.
 * `navigate` is the react-router navigate function.
 */
export function forwardIfPending(navigate: (to: string, opts?: { replace?: boolean }) => void) {
  const dest = peekDestination()
  clearDestination()
  if (!dest) return
  const here = window.location.pathname + window.location.search
  if (dest === here) return
  navigate(dest, { replace: true })
}
