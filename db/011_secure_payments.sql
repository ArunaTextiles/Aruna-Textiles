-- ============================================================
-- Aruna Textile — payment amount check (011). Safe to re-run.
--
-- mark_order_paid() used to accept p_amount_paise and ignore it. The server already
-- verifies the Razorpay payment (signature, order id, captured status, exact amount),
-- and now the database refuses too: an order is only marked paid when the captured
-- amount equals the order total. A mismatch is written to the order timeline and the
-- order stays unpaid (so it is never shipped).
-- ============================================================

create or replace function public.mark_order_paid(p_razorpay_order text, p_payment_id text, p_amount_paise bigint default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  late boolean;
begin
  select * into o from public.orders where razorpay_order_id = p_razorpay_order for update;
  if not found then raise exception 'Order not found for that payment.'; end if;

  late := o.status = 'cancelled' or o.status = 'delivered';
  if o.payment_status = 'paid' then
    return jsonb_build_object('already', true, 'late', late, 'order_no', o.order_no, 'id', o.id);
  end if;

  if p_amount_paise is null or p_amount_paise <> (o.total::bigint * 100) then
    insert into public.order_events (order_id, status, note)
    values (o.id, o.status, 'PAYMENT HELD FOR REVIEW: captured ' || coalesce((p_amount_paise / 100.0)::text, 'unknown')
                            || ' vs order total ' || o.total || ' (' || p_payment_id || ')');
    raise exception 'Payment amount does not match the order total.';
  end if;

  update public.orders
     set payment_status = 'paid', razorpay_payment_id = p_payment_id,
         status = case when o.status = 'awaiting_payment' then 'placed' else o.status end,
         updated_at = now()
   where id = o.id;
  insert into public.order_events (order_id, status, note)
  values (o.id, case when o.status = 'awaiting_payment' then 'placed' else o.status end,
          'Payment verified with Razorpay (' || p_payment_id || ', ₹' || o.total || ')');
  return jsonb_build_object('already', false, 'late', late, 'order_no', o.order_no, 'id', o.id);
end
$$;

-- only the server (service role) may mark orders paid
revoke all on function public.mark_order_paid(text, text, bigint) from public, anon, authenticated;
grant execute on function public.mark_order_paid(text, text, bigint) to service_role;

-- ============================================================
-- Lock down server-only functions.
-- 005_grants.sql granted EXECUTE on every function to anon/authenticated, so the public key
-- that ships in the website could call e.g. mark_order_paid (mark an order paid without
-- paying), server_set_order_status (move any order to shipped), or create_order with its own
-- shipping/discount. These are now callable ONLY by the server (service_role).
-- ============================================================
do $$
declare f text;
begin
  foreach f in array array[
    'public.mark_order_paid(text, text, bigint)',
    'public.server_set_order_status(uuid, text, text)',
    'public.record_payment_failure(text, text, text)',
    'public.attach_order_user(uuid, uuid)',
    'public.apply_refund_status(uuid)',
    'public.expire_unpaid_orders(integer)',
    'public.create_order(jsonb)'
  ] loop
    if to_regprocedure(f) is not null then
      execute 'revoke all on function ' || f || ' from public, anon, authenticated';
      execute 'grant execute on function ' || f || ' to service_role';
    end if;
  end loop;
end
$$;

-- functions the browser legitimately uses stay available
grant execute on function public.is_admin() to anon, authenticated;
do $$ begin
  if to_regprocedure('public.order_timeline(text)') is not null then
    execute 'grant execute on function public.order_timeline(text) to authenticated';
  end if;
  if to_regprocedure('public.track_order(text, text)') is not null then
    execute 'grant execute on function public.track_order(text, text) to anon, authenticated';
  end if;
end $$;

-- new functions are no longer executable by the public key by default
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public grant execute on functions to service_role;

-- check: these should all be false
select p.proname as function,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_run,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in_can_run
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('mark_order_paid', 'server_set_order_status', 'record_payment_failure', 'attach_order_user', 'apply_refund_status', 'expire_unpaid_orders', 'create_order')
order by 1;
