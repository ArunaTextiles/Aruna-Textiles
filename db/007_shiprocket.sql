-- ============================================================
-- Aruna Textile — Shiprocket migration (007)
-- Safe to run on the LIVE database: every statement is idempotent
-- (add column if not exists / create table if not exists).
--
-- What it does:
--   1. Adds Shiprocket columns to public.orders
--      (shiprocket_order_id, shiprocket_shipment_id, label_url).
--   2. Creates public.integration_state — the server-only key/value store
--      used to share the Shiprocket API token across serverless instances
--      (and to pause logins after a rejected attempt). RLS is ON with no
--      policies: only the service_role key (used by the API) can touch it.
--   3. Grants service_role access.
--
-- Run this in the Supabase SQL Editor, then set the SHIPROCKET_* env vars
-- in Vercel and redeploy. Until then the store ships at the flat fee and
-- everything else keeps working.
-- ============================================================

-- ── 1. Shiprocket columns on orders ──
alter table public.orders add column if not exists shiprocket_order_id text;
alter table public.orders add column if not exists shiprocket_shipment_id text;
alter table public.orders add column if not exists label_url text;
create index if not exists orders_awb_idx on public.orders (awb);

-- ── 2. integration state (server only: RLS on, no policies) ──
create table if not exists public.integration_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.integration_state enable row level security;

-- ── 3. grants ──
grant select on table public.integration_state to service_role;
grant select, insert, update, delete on table public.integration_state to service_role;
grant select, update on table public.orders to service_role;
