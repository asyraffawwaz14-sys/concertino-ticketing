-- Group offer per show: a percentage off when one order has at least N tickets.
-- Early bird and group offer don't stack; checkout applies whichever is larger. Promo codes still
-- apply on top. Like the early bird, the price is computed here, never trusted from the browser.

alter table public.events
  add column group_min_tickets int check (group_min_tickets between 2 and 50),
  add column group_percent int check (group_percent between 1 and 90),
  add constraint events_group_offer_complete check ((group_min_tickets is null) = (group_percent is null));

alter table public.orders add column group_percent int;

-- The group percentage an order of p_count tickets gets for a show, or null.
create function public.group_percent_for(p_event_id uuid, p_count int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select e.group_percent from public.events e
  where e.id = p_event_id and e.group_percent is not null and p_count >= e.group_min_tickets
$$;

-- A price after a percentage discount, rounded to whole rupiah (unchanged when pct is null).
create function public.discounted_price(p_price int, p_pct int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when p_pct is null or p_price <= 0 then p_price else round(p_price * (100 - p_pct) / 100.0)::int end
$$;

-- The percentage an order of p_count tickets gets right now: the larger of early bird and group offer.
create function public.order_discount_percent(p_event_id uuid, p_count int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(greatest(coalesce(public.active_early_bird(p_event_id), 0), coalesce(public.group_percent_for(p_event_id, p_count), 0)), 0)
$$;

grant execute on function public.group_percent_for(uuid, int) to anon, authenticated;
grant execute on function public.order_discount_percent(uuid, int) to anon, authenticated;
grant execute on function public.discounted_price(int, int) to anon, authenticated;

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
  v_early int;
  v_group int;
  v_pct int;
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

  select count(*) into v_count
  from public.event_seats es
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  if v_count = 0 then
    raise exception 'no_held_seats';
  end if;

  -- Early bird and group offer don't stack: the buyer gets the larger of the two.
  v_early := public.active_early_bird(p_event_id);
  v_group := public.group_percent_for(p_event_id, v_count);
  v_pct := nullif(greatest(coalesce(v_early, 0), coalesce(v_group, 0)), 0);
  if coalesce(v_group, 0) > coalesce(v_early, 0) then
    v_early := null;
  else
    v_group := null;
  end if;

  select coalesce(sum(public.discounted_price(t.price, v_pct)), 0) into v_subtotal
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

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
    customer_email, customer_name, promo_code_id, promo_code, early_bird_percent, group_percent
  )
  select
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_subtotal, v_discount, v_subtotal - v_discount,
    v_expires, v_mode,
    u.email,
    coalesce(p.full_name, nullif(trim(u.raw_user_meta_data ->> 'full_name'), '')),
    v_promo_id, v_promo_code, v_early, v_group
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = v_uid
  returning * into v_order;

  insert into public.order_items (order_id, seat_id, tier_id, price)
  select v_order.id, es.seat_id, es.tier_id, public.discounted_price(t.price, v_pct)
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

-- The promo preview uses the same discounted subtotal as checkout, so its total matches.
create or replace function public.check_promo(p_event_id uuid, p_code text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count int;
  v_pct int;
  v_subtotal int;
  r record;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into v_count
  from public.event_seats es
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();
  v_pct := public.order_discount_percent(p_event_id, v_count);

  select coalesce(sum(public.discounted_price(t.price, v_pct)), 0) into v_subtotal
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  select * into r from public.resolve_promo(p_event_id, p_code, v_count, v_subtotal, false);

  return json_build_object(
    'code', r.code,
    'category', r.category,
    'kind', r.kind,
    'discount', r.discount,
    'subtotal', v_subtotal,
    'total', v_subtotal - r.discount,
    'max_seats', r.max_seats
  );
end;
$$;
