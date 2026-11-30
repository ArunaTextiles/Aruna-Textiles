-- Aruna Textile — customer bag + saved details (run in Supabase SQL Editor AFTER schema.sql).
--
-- Mirrors the Kridhya reference (backend/database/003_customers.sql): a signed-in
-- customer's bag is stored on their account, so the exact bag that was entered
-- before sign-in is waiting on any device / browser profile after they sign in
-- (the implicit-flow confirmation link works cross-profile).
--
-- Safe to re-run.

-- Saved bag per signed-in customer
create table if not exists public.carts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  items jsonb not null default '[]'::jsonb,   -- [{ "slug": "...", "size": "...", "qty": 1 }]
  updated_at timestamptz not null default now()
);
alter table public.carts enable row level security;
drop policy if exists "customers manage own cart" on public.carts;
create policy "customers manage own cart" on public.carts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Saved checkout details (name, phone, last delivery address) for faster checkout
create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text,
  phone text,
  address jsonb,                              -- { line1, line2, city, state, pin }
  updated_at timestamptz not null default now()
);
alter table public.customer_profiles enable row level security;
drop policy if exists "customers manage own profile" on public.customer_profiles;
create policy "customers manage own profile" on public.customer_profiles for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- The anon key can't write these (RLS blocks it); authenticated customers manage their own rows
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.carts to authenticated;
grant select, insert, update, delete on table public.customer_profiles to authenticated;
