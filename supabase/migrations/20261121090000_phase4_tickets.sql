-- Phase 4: e-tickets. finalize_order issues one ticket per seat when an order becomes paid
-- (Midtrans, admin-confirmed transfer, or a free invitation). Each ticket carries a random token that
-- its QR code encodes; staff look tickets up by token at the door (check-in comes in Phase 6).

create type public.ticket_status as enum ('valid', 'used', 'void');

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  event_id uuid not null references public.events (id) on delete restrict,
  seat_id uuid not null references public.seats (id) on delete restrict,
  tier_id uuid not null references public.ticket_tiers (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete restrict,
  -- 64 hex chars from two v4 UUIDs (~244 random bits): unguessable, safe to put in a URL.
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  status public.ticket_status not null default 'valid',
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (order_id, seat_id)
);

-- A seat can only have one live ticket per event.
create unique index tickets_one_live_per_seat on public.tickets (event_id, seat_id) where status <> 'void';
create index tickets_user_idx on public.tickets (user_id, created_at desc);

alter table public.tickets enable row level security;

create policy "Holders read own tickets, staff read all"
  on public.tickets for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

-- No write policies: tickets are issued and updated only by security definer functions.

create function public.issue_tickets(p_order_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_issued int;
begin
  insert into public.tickets (order_id, event_id, seat_id, tier_id, user_id)
  select o.id, o.event_id, oi.seat_id, oi.tier_id, o.user_id
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.id = p_order_id and o.status = 'paid'
  on conflict (order_id, seat_id) do nothing;
  get diagnostics v_issued = row_count;
  return v_issued;
end;
$$;

revoke execute on function public.issue_tickets(uuid) from public, anon, authenticated;

-- finalize_order, revised: issue tickets in the same transaction that marks the seats sold.
create or replace function public.finalize_order(p_code text, p_status public.order_status, p_payment_type text default null)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_items int;
  v_still_ours int;
begin
  if p_status = 'pending' then
    raise exception 'invalid_status';
  end if;

  select * into v_order from public.orders where code = p_code for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  if v_order.status <> 'pending' then
    -- Money arrived for an order we already closed: flag it for a manual refund.
    if p_status = 'paid' and v_order.status in ('expired', 'cancelled', 'failed') then
      update public.orders set status = 'conflict', payment_type = p_payment_type where id = v_order.id;
      return 'conflict';
    end if;
    return v_order.status;
  end if;

  if p_status = 'paid' then
    select count(*) into v_items from public.order_items where order_id = v_order.id;
    select count(*) into v_still_ours
    from public.event_seats
    where order_id = v_order.id and status = 'held';

    if v_still_ours = v_items then
      update public.event_seats
      set status = 'sold', held_by = null, held_until = null
      where order_id = v_order.id;

      update public.orders
      set status = 'paid', paid_at = now(), payment_type = p_payment_type
      where id = v_order.id;

      perform public.issue_tickets(v_order.id);
      return 'paid';
    end if;

    -- A seat slipped away (hold lapsed and someone else took it): release the rest, refund manually.
    update public.event_seats
    set status = 'available', held_by = null, held_until = null, order_id = null
    where order_id = v_order.id and status = 'held';

    update public.orders set status = 'conflict', payment_type = p_payment_type where id = v_order.id;
    return 'conflict';
  end if;

  update public.event_seats
  set status = 'available', held_by = null, held_until = null, order_id = null
  where order_id = v_order.id and status = 'held';

  update public.orders set status = p_status, payment_type = p_payment_type where id = v_order.id;
  return p_status;
end;
$$;

-- Backfill tickets for orders paid before this migration.
select public.issue_tickets(id) from public.orders where status = 'paid';
