-- ============================================================
-- Aruna Textile — customer order timeline (009)
-- Safe to re-run (create or replace).
--
-- The order tracking page used to invent its timeline (order time + 1 hour per step)
-- because customers cannot read public.order_events (RLS: admins only), and the raw
-- event notes contain internal details (payment ids, Shiprocket errors, admin names).
--
-- order_timeline(order_no) returns only what a customer should see, and only for the
-- signed-in owner of the order (or an admin):
--   [{ "status": "placed", "at": "...", "note": null }, ...]
--   - the first time each status was reached
--   - courier scan updates ("Courier: In Transit - Delhi") as extra entries
-- ============================================================

create or replace function public.order_timeline(p_order_no text)
returns jsonb
language sql stable security definer set search_path = public as $$
  with o as (
    select id from public.orders
    where order_no = p_order_no
      and (user_id = auth.uid() or public.is_admin())
    limit 1
  ),
  firsts as (
    select distinct on (e.status) e.status, e.created_at as at, null::text as note
    from public.order_events e join o on o.id = e.order_id
    order by e.status, e.created_at
  ),
  scans as (
    select e.status, e.created_at as at, substr(e.note, 10) as note
    from public.order_events e join o on o.id = e.order_id
    where e.note like 'Courier: %'
  )
  select coalesce(jsonb_agg(jsonb_build_object('status', status, 'at', at, 'note', note) order by at), '[]'::jsonb)
  from (select * from firsts union all select * from scans) t
$$;

revoke all on function public.order_timeline(text) from public;
grant execute on function public.order_timeline(text) to authenticated, service_role;
