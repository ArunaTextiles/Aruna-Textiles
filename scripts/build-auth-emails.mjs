// Builds the Supabase Auth email templates (db/email-templates/*.html) from the SAME layout
// as the order emails (server/src/email.js), so every email carries the identical Aruna header.
// Run:  node scripts/build-auth-emails.mjs   → then paste each file into
// Supabase > Authentication > Emails > Templates (subject is in the file's first comment).
import { mkdirSync, writeFileSync } from 'node:fs'

// Supabase fills these in when it sends; the layout reads SITE_URL for the logo + links
process.env.SITE_URL = '{{ .SiteURL }}'
const { shell, button } = await import('../server/src/email.js')

const code = `<p style="margin:24px 0;text-align:center;"><span style="display:inline-block;padding:14px 22px 14px 32px;background:#FFFFFF;border:1px solid #E7DCC9;font-family:Arial,Helvetica,sans-serif;font-weight:bold;font-size:34px;letter-spacing:10px;color:#1E1812;">{{ .Token }}</span></p>`
const ignore = `<p style="margin-top:26px;font-size:12px;color:#8A7A66;">If you didn’t ask for this, you can ignore this email — nothing changes on your account.</p>`

const templates = {
  'magic-link.html': ['Magic Link', 'Your Aruna Textiles sign-in code: {{ .Token }}', 'Your sign-in code',
    `<p>Enter this code on the sign-in screen to continue:</p>${code}<p>It works once and expires in 1 hour. Or sign in with one tap:</p>${button('{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email', 'Sign in')}`],
  'confirm-signup.html': ['Confirm signup', 'Confirm your Aruna Textiles account', 'Confirm your email',
    `<p>Welcome to Aruna Textiles. Please confirm this email address to finish creating your account.</p>${button('{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=signup', 'Confirm my email')}<p>Or enter this code: <strong style="letter-spacing:3px;color:#1E1812;">{{ .Token }}</strong></p>`],
  'reset-password.html': ['Reset Password', 'Reset your Aruna Textiles password', 'Reset your password',
    `<p>We received a request to reset the password for your Aruna Textiles account.</p>${button('{{ .SiteURL }}/account/reset?token_hash={{ .TokenHash }}&type=recovery', 'Choose a new password')}<p>This link works once and expires in 1 hour.</p>`],
  'change-email.html': ['Change Email Address', 'Confirm your new email for Aruna Textiles', 'Confirm your new email',
    `<p>Please confirm that you want to use <strong style="color:#1E1812;">{{ .NewEmail }}</strong> for your Aruna Textiles account.</p>${button('{{ .SiteURL }}/account?token_hash={{ .TokenHash }}&type=email_change', 'Confirm new email')}`],
}

const dir = new URL('../db/email-templates/', import.meta.url)
mkdirSync(dir, { recursive: true })
for (const [file, [name, subject, title, body]] of Object.entries(templates)) {
  const html = `<!-- Supabase > Authentication > Emails > Templates > ${name}
     Subject: ${subject}
     Paste everything below into "Message body" (Source). Sent through Brevo SMTP. -->
${shell(title, body + ignore)}`
  writeFileSync(new URL(file, dir), html)
  console.log('wrote db/email-templates/' + file)
}
