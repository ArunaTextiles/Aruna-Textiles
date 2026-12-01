import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/aruna.css'
import './styles/app.css'
import './styles/store.css'

// ── entry-point normalization for email auth links ─────────────────────────────
// GoTrue's implicit-flow links (reset password, sign-in code, confirm signup) deliver
// the session as a URL FRAGMENT after its 303:
//   https://arunatextiles.com/<any-page>#access_token=…&refresh_token=…&type=recovery
// React Router would treat that fragment as a hash of the page it landed on — so a
// recovery link bounced by the dashboard settings lands on HOME and the reset form
// never appears (the "clicking the link sends me to the homepage" bug). Before the app
// mounts, route each link type to its flow, keeping the fragment so the Supabase
// client (detectSessionInUrl) can exchange it:
//   type=recovery          → /account/reset   (reset form, then sign-in required)
//   everything else        → /account         (sign-in / confirm)
try {
  const u = new URL(window.location.href)
  const frag = new URLSearchParams(u.hash.replace(/^#/, ''))
  const hasSession = frag.has('access_token') || frag.has('refresh_token') || frag.has('code') || frag.has('token_hash')
  if (hasSession) {
    const type = frag.get('type') || new URLSearchParams(u.search).get('type')
    const target = type === 'recovery' ? '/account/reset' : '/account'
    if (u.pathname !== target) window.location.replace(`${target}${u.search}${u.hash}`)
  } else if (frag.has('error') || frag.has('error_code')) {
    // Used/expired email link (#error_code=otp_expired …): send the user to the
    // sign-in screen, which shows the "link expired" notice + resend options.
    if (u.pathname !== '/account') window.location.replace(`/account${u.search}${u.hash}`)
  }
} catch {
  /* malformed URL — the app still boots normally */
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
