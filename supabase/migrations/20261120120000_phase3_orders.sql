-- Phase 3: orders and Midtrans payment.
-- create_order turns the caller's held seats into a pending order and keeps them locked for 15 minutes,
-- matching the Midtrans payment expiry. Only the server (service role) can finalize an order, after it
-- has verified the Midtrans notification signature.

create type public.order_status as enum ('pending', 'paid', 'expired', 'cancelled', 'failed', 'conflict');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  user_id uuid not null references auth.users (id) on delete restrict,
  event_id uuid not null references public.events (id) on delete restrict,
  status public.order_status not null default 'pending',
  total int not null check (total >= 0),
  expires_at timestamptz not null,
  payment_token text,
  payment_url text,
  payment_type text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_user_idx on public.orders (user_id, created_at desc);
create unique index orders_one_pending_per_user_event on public.orders (user_id, event_id) where status = 'pending';

create table public.order_items (
  order_id uuid not null references public.orders (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete restrict,
  tier_id uuid not null references public.ticket_tiers (id) on delete restrict,
  price int not null check (price >= 0),
  primary key (order_id, seat_id)
);

alter table public.event_seats add column order_id uuid references public.orders (id) on delete set null;

create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function public.touch_updated_at();

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

create policy "Users read own orders, admins read all"
  on public.orders for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

create policy "Users read own order items, admins read all"
  on public.order_items for select
  to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and (o.user_id = (select auth.uid()) or public.is_admin())
  ));

-- No insert/update/delete policies: orders change only through the functions below.

-- ---------------------------------------------------------------------------
-- Seat holds, revised: seats attached to a pending order can't be released or re-timed by the
-- customer, and new holds are blocked while a checkout is in progress.
-- ---------------------------------------------------------------------------

create or replace function public.hold_seats(p_event_id uuid, p_seat_ids uuid[])
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_until timestamptz := now() + interval '10 minutes';
  v_max int;
  v_event_status public.event_status;
  v_requested int;
  v_existing int;
  v_updated int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select count(distinct id) into v_requested from unnest(p_seat_ids) as id;
  if v_requested = 0 then
    raise exception 'no_seats';
  end if;

  select max_seats_per_order, status into v_max, v_event_status
  from public.events where id = p_event_id;
  if v_event_status is distinct from 'published' then
    raise exception 'event_not_on_sale';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_event_id::text, 0));

  if exists (
    select 1 from public.orders
    where user_id = v_uid and event_id = p_event_id and status = 'pending' and expires_at > now()
  ) then
    raise exception 'checkout_in_progress';
  end if;

  select count(*) into v_existing
  from public.event_seats
  where event_id = p_event_id
    and held_by = v_uid
    and status = 'held'
    and held_until > now()
    and seat_id <> all (p_seat_ids);

  if v_existing + v_requested > v_max then
    raise exception 'too_many_seats';
  end if;

  -- Reclaiming a lapsed hold also detaches it from any abandoned order.
  update public.event_seats
  set status = 'held', held_by = v_uid, held_until = v_until, order_id = null
  where event_id = p_event_id
    and seat_id = any (p_seat_ids)
    and (
      status = 'available'
      or (status = 'held' and (held_until <= now() or held_by = v_uid))
    );
  get diagnostics v_updated = row_count;

  if v_updated <> v_requested then
    raise exception 'seat_unavailable';
  end if;

  update public.event_seats
  set held_until = v_until
  where event_id = p_event_id and held_by = v_uid and status = 'held' and held_until > now() and order_id is null;

  return v_until;
end;
$$;

create or replace function public.release_seats(p_event_id uuid, p_seat_ids uuid[] default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_released int;
begin
  update public.event_seats
  set status = 'available', held_by = null, held_until = null
  where event_id = p_event_id
    and held_by = (select auth.uid())
    and status = 'held'
    and order_id is null
    and (p_seat_ids is null or seat_id = any (p_seat_ids));
  get diagnostics v_released = row_count;
  return v_released;
end;
$$;

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

-- Returns the caller's pending order for the event, creating it from their held seats if needed.
create function public.create_order(p_event_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_expires timestamptz := now() + interval '15 minutes';
  v_order public.orders;
  v_count int;
  v_total int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_event_id::text, 0));

  update public.orders
  set status = 'expired'
  where user_id = v_uid and event_id = p_event_id and status = 'pending' and expires_at <= now();

  select * into v_order
  from public.orders
  where user_id = v_uid and event_id = p_event_id and status = 'pending';
  if found then
    return v_order;
  end if;

  select count(*), coalesce(sum(t.price), 0) into v_count, v_total
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  if v_count = 0 then
    raise exception 'no_held_seats';
  end if;

  insert into public.orders (code, user_id, event_id, total, expires_at)
  values (
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_total, v_expires
  )
  returning * into v_order;

  insert into public.order_items (order_id, seat_id, tier_id, price)
  select v_order.id, es.seat_id, es.tier_id, t.price
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  update public.event_seats
  set order_id = v_order.id, held_until = v_expires
  where event_id = p_event_id and held_by = v_uid and status = 'held' and held_until > now();

  return v_order;
end;
$$;

-- Called by the server after verifying a Midtrans notification. Idempotent: repeated notifications
-- for a finished order return its current status unchanged.
create function public.finalize_order(p_code text, p_status public.order_status, p_payment_type text default null)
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

revoke execute on function public.create_order(uuid) from public, anon;
revoke execute on function public.finalize_order(text, public.order_status, text) from public, anon, authenticated;

grant execute on function public.create_order(uuid) to authenticated;
grant execute on function public.finalize_order(text, public.order_status, text) to service_role;
