-- Phase 5a: venue layouts and invitation-only tiers.
-- * seats.row_order controls row display order (e.g. a VVIP row in front of row A).
-- * venues.layout holds non-seat markers such as the FOH desk, rendered on the seat map.
-- * ticket_tiers.invitation_only seats (VVIP) can only be claimed with a free code that has includes_vvip.
-- * events.time_tba shows the date with "time to be announced".
-- * A zero-total order without a code is rejected, so an unpriced event can never give seats away.

alter table public.seats add column row_order int not null default 0;
alter table public.venues add column layout jsonb not null default '{}'::jsonb;
alter table public.ticket_tiers add column invitation_only boolean not null default false;
alter table public.promo_codes add column includes_vvip boolean not null default false;
alter table public.events add column time_tba boolean not null default false;

-- get_seat_map gains row_order, so it is recreated (return type changed).
drop function public.get_seat_map(uuid);

create function public.get_seat_map(p_event_id uuid)
returns table (
  seat_id uuid,
  section text,
  row_label text,
  row_order int,
  seat_number int,
  tier_id uuid,
  status public.seat_status,
  mine boolean,
  held_until timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.section,
    s.row_label,
    s.row_order,
    s.seat_number,
    es.tier_id,
    case
      when es.status = 'held' and es.held_until <= now() then 'available'::public.seat_status
      else es.status
    end,
    coalesce(es.status = 'held' and es.held_until > now() and es.held_by = (select auth.uid()), false),
    case when es.held_by = (select auth.uid()) and es.held_until > now() then es.held_until end
  from public.event_seats es
  join public.seats s on s.id = es.seat_id
  join public.events e on e.id = es.event_id
  where es.event_id = p_event_id
    and (e.status <> 'draft' or public.is_staff())
  order by s.row_order, s.row_label, s.seat_number
$$;

revoke execute on function public.get_seat_map(uuid) from public;
grant execute on function public.get_seat_map(uuid) to anon, authenticated;

create or replace function public.resolve_promo(p_event_id uuid, p_code text, p_seat_count int, p_subtotal int, p_lock boolean default false)
returns table (promo_id uuid, code text, category text, kind public.promo_kind, discount int, max_seats int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.promo_codes;
  v_uid uuid := (select auth.uid());
  v_used int;
begin
  if p_lock then
    select * into v from public.promo_codes where promo_codes.code = upper(trim(p_code)) for update;
  else
    select * into v from public.promo_codes where promo_codes.code = upper(trim(p_code));
  end if;

  if not found or not v.active or (v.event_id is not null and v.event_id <> p_event_id) then
    raise exception 'promo_invalid';
  end if;
  if v.valid_until is not null and v.valid_until <= now() then
    raise exception 'promo_expired';
  end if;

  select count(*) into v_used
  from public.orders o
  where o.promo_code_id = v.id and (o.status = 'paid' or (o.status = 'pending' and o.expires_at > now()));
  if v.max_uses is not null and v_used >= v.max_uses then
    raise exception 'promo_used_up';
  end if;

  if v.one_per_user and exists (
    select 1 from public.orders o
    where o.promo_code_id = v.id and o.user_id = v_uid
      and (o.status = 'paid' or (o.status = 'pending' and o.expires_at > now()))
  ) then
    raise exception 'promo_already_used';
  end if;

  if v.max_seats_per_order is not null and p_seat_count > v.max_seats_per_order then
    raise exception 'promo_seat_limit:%', v.max_seats_per_order;
  end if;

  -- Invitation-only seats (VVIP) need a free code that is explicitly allowed to claim them.
  if exists (
    select 1
    from public.event_seats es
    join public.ticket_tiers t on t.id = es.tier_id
    where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now()
      and t.invitation_only
  ) and not (v.kind = 'free' and v.includes_vvip) then
    raise exception 'promo_not_for_vvip';
  end if;

  return query select
    v.id,
    v.code,
    v.category,
    v.kind,
    case v.kind
      when 'free' then p_subtotal
      when 'percent' then p_subtotal * v.value / 100
      else least(v.value, p_subtotal)
    end,
    v.max_seats_per_order;
end;
$$;

create or replace function public.create_order(p_event_id uuid, p_promo_code text default null)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_mode public.payment_mode;
  v_expires timestamptz;
  v_order public.orders;
  v_count int;
  v_subtotal int;
  v_discount int := 0;
  v_promo_id uuid;
  v_promo_code text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select mode,
         now() + make_interval(mins => case when mode = 'manual' then manual_window_minutes else 15 end)
  into v_mode, v_expires
  from public.payment_settings;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_event_id::text, 0));

  update public.orders
  set status = 'expired'
  where user_id = v_uid and event_id = p_event_id and status = 'pending' and expires_at <= now();

  select * into v_order
  from public.orders
  where user_id = v_uid and event_id = p_event_id and status = 'pending';
  if found then
    -- A code can't be added to an order that already exists; the buyer cancels it first.
    if nullif(trim(p_promo_code), '') is not null and v_order.promo_code is distinct from upper(trim(p_promo_code)) then
      raise exception 'checkout_in_progress';
    end if;
    return v_order;
  end if;

  select count(*), coalesce(sum(t.price), 0) into v_count, v_subtotal
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  if v_count = 0 then
    raise exception 'no_held_seats';
  end if;

  if nullif(trim(p_promo_code), '') is not null then
    select r.promo_id, r.code, r.discount into v_promo_id, v_promo_code, v_discount
    from public.resolve_promo(p_event_id, p_promo_code, v_count, v_subtotal, true) r;
  end if;

  if v_promo_id is null then
    -- Without a code, invitation-only seats can't be checked out...
    if exists (
      select 1
      from public.event_seats es
      join public.ticket_tiers t on t.id = es.tier_id
      where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now()
        and t.invitation_only
    ) then
      raise exception 'invitation_required';
    end if;
    -- ...and a zero total (price not set yet) must never book seats for free.
    if v_subtotal = 0 then
      raise exception 'price_not_set';
    end if;
  end if;

  insert into public.orders (
    code, user_id, event_id, subtotal, discount, total, expires_at, payment_method,
    customer_email, customer_name, promo_code_id, promo_code
  )
  select
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_subtotal, v_discount, v_subtotal - v_discount,
    v_expires, v_mode,
    u.email,
    coalesce(p.full_name, nullif(trim(u.raw_user_meta_data ->> 'full_name'), '')),
    v_promo_id, v_promo_code
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = v_uid
  returning * into v_order;

  insert into public.order_items (order_id, seat_id, tier_id, price)
  select v_order.id, es.seat_id, es.tier_id, t.price
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  update public.event_seats
  set order_id = v_order.id, held_until = v_expires
  where event_id = p_event_id and held_by = v_uid and status = 'held' and held_until > now();

  -- Full invitation: nothing to pay, book the seats now.
  if v_order.total = 0 then
    perform public.finalize_order(v_order.code, 'paid', 'invitation');
    select * into v_order from public.orders where id = v_order.id;
  end if;

  return v_order;
end;
$$;
