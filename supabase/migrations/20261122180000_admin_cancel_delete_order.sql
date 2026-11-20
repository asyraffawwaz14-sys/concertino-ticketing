-- Admin order actions.
-- Cancel: for a real order that is called off or refunded. Tickets are voided (rejected at the door),
--   seats go back on sale, and the order stays on record as 'cancelled' with the reason.
-- Delete: for test/demo orders. The order, its tickets and check-in log rows are removed for good and
--   its seats freed. Cancelled orders no longer count towards promo code limits; deleted ones vanish.

create function public.admin_cancel_order(p_order_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.order_status;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  select status into v_status from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_status not in ('paid', 'conflict') then
    raise exception 'order_not_cancellable';
  end if;

  update public.tickets set status = 'void' where order_id = p_order_id and status <> 'void';

  update public.event_seats
  set status = 'available', order_id = null, held_by = null, held_until = null
  where order_id = p_order_id;

  update public.orders
  set status = 'cancelled', reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_note = coalesce(nullif(trim(p_note), ''), review_note)
  where id = p_order_id;
end;
$$;

create function public.admin_delete_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'order_not_found';
  end if;

  update public.event_seats
  set status = 'available', order_id = null, held_by = null, held_until = null
  where order_id = p_order_id;

  delete from public.check_ins where ticket_id in (select id from public.tickets where order_id = p_order_id);
  delete from public.tickets where order_id = p_order_id;
  delete from public.orders where id = p_order_id;  -- order_items and email log cascade
end;
$$;

revoke execute on function public.admin_cancel_order(uuid, text) from public, anon;
revoke execute on function public.admin_delete_order(uuid) from public, anon;
grant execute on function public.admin_cancel_order(uuid, text) to authenticated;
grant execute on function public.admin_delete_order(uuid) to authenticated;
