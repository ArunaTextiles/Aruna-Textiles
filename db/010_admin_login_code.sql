-- ============================================================
-- Aruna Textile — admin sign-in with a one-time email code + forgot password (010)
-- Same design as the Kridhya reference. Run once in Supabase:
-- SQL Editor > New query > paste this whole file > Run. Safe to re-run.
--
-- How it works: a password alone no longer makes someone an admin. After the password,
-- the server emails a 6-digit code through Brevo; only when that code is entered is THIS
-- login session (the session_id inside the user's sign-in token) marked as verified.
-- public.is_admin() — which every admin RLS policy relies on — now also requires a
-- verified session (12 hours), so the step cannot be skipped from the browser.
-- ============================================================

-- codes waiting to be entered (server only: RLS on, no policies)
create table if not exists public.admin_login_codes (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  sent_at timestamptz not null default now()
);
alter table public.admin_login_codes enable row level security;

-- admin sessions that passed the code check (server only)
create table if not exists public.admin_verified_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  verified_at timestamptz not null default now()
);
alter table public.admin_verified_sessions enable row level security;

-- forgot-password codes, one per admin email (server only)
create table if not exists public.admin_reset_codes (
  email text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  sent_at timestamptz not null default now()
);
alter table public.admin_reset_codes enable row level security;

grant select, insert, update, delete on table public.admin_login_codes to service_role;
grant select, insert, update, delete on table public.admin_reset_codes to service_role;
grant select, insert, update, delete on table public.admin_verified_sessions to service_role;
grant select on table public.admins to service_role;

-- listed as an admin (password step) — only decides whether to send a code
create or replace function public.is_admin_account() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- full admin: listed AND this sign-in session entered a valid code within the last 12 hours
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
     and exists (
       select 1 from public.admin_verified_sessions v
       where v.user_id = auth.uid()
         and v.session_id::text = coalesce(auth.jwt() ->> 'session_id', '')
         and v.verified_at > now() - interval '12 hours'
     )
$$;

-- forgot password: look up an ADMIN by email (server only — never exposed to the browser)
create or replace function public.admin_user_by_email(p_email text)
returns table (user_id uuid, email text)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text
  from auth.users u join public.admins a on a.user_id = u.id
  where lower(u.email) = lower(trim(p_email))
  limit 1
$$;
revoke all on function public.admin_user_by_email(text) from public, anon, authenticated;
grant execute on function public.admin_user_by_email(text) to service_role;

grant execute on function public.is_admin_account() to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ───────────────────────── who is an admin ─────────────────────────
-- Each admin first needs a login: Authentication > Users > Add user > Create new user
-- (email + password, tick "Auto Confirm User"), or sign up on the website.
-- Then add them here (replace the email):
--
--   insert into public.admins (user_id)
--   select id from auth.users where lower(email) = lower('owner@example.com')
--   on conflict do nothing;
--
-- To remove an admin:
--   delete from public.admins where user_id = (select id from auth.users where lower(email) = lower('owner@example.com'));

-- check: who is an admin now
select u.email, a.created_at as admin_since
from public.admins a join auth.users u on u.id = a.user_id
order by a.created_at;
