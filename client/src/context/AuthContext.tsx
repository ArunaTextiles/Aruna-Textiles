import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { hasSupabase, supabase } from '../lib/supabase'
import { linkFromUrl, signOut as doSignOut, verifyEmailLink } from '../lib/auth'
import { forwardIfPending } from '../lib/destination'

export interface AuthUser {
  id: string
  email: string
  name?: string
}

// Shape the reference (Kridhya) checkout + SignIn consume: user, ready, ensure, setUser, signOut.
interface AuthCtx {
  user: AuthUser | null
  loading: boolean
  ready: boolean
  ensure: () => Promise<AuthUser | null>
  setUser: (u: AuthUser | null) => void
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

const toAuthUser = (u: { id: string; email?: string } | null | undefined): AuthUser | null =>
  u ? { id: u.id, email: u.email || '', name: (u as { user_metadata?: { full_name?: string } }).user_metadata?.full_name } : null

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [user, setUserRaw] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const listening = useRef(false)
  let sub: { data: { subscription: { unsubscribe: () => void } } } | undefined
  // fire the "you're signed in" notice at most once per link click
  const confirmed = useRef(false)

  // one-time read of the URL's auth-link params (signup / recovery / magic-link)
  const link = useMemo(() => linkFromUrl(), [])
  // recovery context: a ?token_hash=…&type=recovery link OR the default-template
  // fragment (#access_token=…&type=recovery) that detectSessionInUrl exchanges on load.
  // Must match the fragment shape too, otherwise a reset link would be treated as a
  // plain sign-in and forward the user OFF the reset form.
  const hasSessionFragment = /[?&#](access_token|refresh_token|code)=/.test(window.location.href)
  const isRecovery = link.type === 'recovery' && !!(link.tokenHash || hasSessionFragment)
  // arrived via an email link: a custom ?token_hash=…/#/token_hash=… link, or the
  // DEFAULT-template fragment (#access_token=… / ?code=…) that detectSessionInUrl consumes.
  const cameFromLink = !!(link.tokenHash || hasSessionFragment)

  const fireConfirmed = () => {
    if (confirmed.current) return
    confirmed.current = true
    window.dispatchEvent(new CustomEvent('aruna:auth-confirmed', { detail: { type: link.type } }))
  }
  const tidyUrl = () => {
    const url = new URL(window.location.href)
    ;['code', 'token_hash', 'type', 'error_code', 'error_description', 'next', 'passwordReset'].forEach((k) => url.searchParams.delete(k))
    // drop a session fragment (#access_token=…&type=… — the default-template link shape)
    if (/[?&](access_token|refresh_token|code|token_hash)=/.test(url.hash)) url.hash = ''
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash)
  }

  // A link just completed sign-in: toast + clean URL, then forward to the page the shopper
  // was on when they started the flow (remembered in localStorage), NOT the site root
  // the link bounced them to. No remembered destination → stay where the link landed.
  const landUser = () => {
    fireConfirmed()
    tidyUrl()
    forwardIfPending(navigate)
  }

  // Subscribe to live auth changes (sign-in on another tab, OTP confirm, magic link, …).
  const listen = useCallback(() => {
    if (!hasSupabase || listening.current) return
    listening.current = true
    sub = supabase().auth.onAuthStateChange((e, s) => {
      setUserRaw(toAuthUser(s?.user))
      // implicit-flow confirmation links sign the user in here, in ANY browser/profile —
      // surface that with the toast, clean the URL, and forward to the remembered page.
      if (e === 'SIGNED_IN' && cameFromLink && !isRecovery) landUser()
    })
    // landUser only touches refs + navigate, so the stable deps are enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameFromLink, isRecovery])

  // Initial session + start listening.
  useEffect(() => {
    if (!hasSupabase) {
      setLoading(false)
      return
    }
    supabase()
      .auth.getSession()
      .then(({ data }) => {
        const u = toAuthUser(data.session?.user)
        setUserRaw(u)
        setLoading(false)
        // already signed in via the link (a token exchanged on load): confirm + forward
        if (u && cameFromLink && !isRecovery) landUser()
      })
    listen()

    // token_hash (implicit-flow) links: verify explicitly, then sign in + confirm + forward.
    if (link.tokenHash && !isRecovery && ['signup', 'email', 'magiclink', 'invite', 'email_change'].includes(link.type || '')) {
      verifyEmailLink(link.tokenHash, link.type || 'signup')
        .then((u) => {
          if (u) {
            setUserRaw(toAuthUser(u))
            landUser()
          }
        })
        .catch(() => { /* the Account page shows the friendly message via linkFromUrl() */ })
    }
    return () => sub?.data.subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listen, link, cameFromLink, isRecovery])

  const setUser = useCallback((u: AuthUser | null) => setUserRaw(u), [])

  // Load auth on demand (checkout / account) and start listening for sign-in.
  const ensure = useCallback(async () => {
    if (!hasSupabase) return null
    const { data } = await supabase().auth.getSession()
    const u = toAuthUser(data.session?.user)
    setUserRaw(u)
    setLoading(false)
    listen()
    return u
  }, [listen])

  const signOut = useCallback(async () => {
    await doSignOut()
    setUserRaw(null)
  }, [])

  const value = useMemo<AuthCtx>(
    () => ({ user, loading, ready: !loading, ensure, setUser, signOut }),
    [user, loading, ensure, setUser, signOut],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAuth = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside provider')
  return c
}
