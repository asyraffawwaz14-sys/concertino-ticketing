-- Early-bird discount per show: a percentage off every paid category between two moments (WIB).
-- Prices are computed in the database at checkout, so the struck-through price on the site is only
-- a display; buyers always pay what create_order calculates. Promo codes apply on top of the
-- discounted subtotal. Invitation-only categories are unaffected (their codes waive them anyway).

alter table public.events
  add column early_bird_percent int check (early_bird_percent between 1 and 90),
  add column early_bird_starts_at timestamptz,
  add column early_bird_ends_at timestamptz,
  add constraint events_early_bird_window check (
    early_bird_percent is null
    or (early_bird_ends_at is not null and (early_bird_starts_at is null or early_bird_starts_at < early_bird_ends_at))
  );

-- Kept on the order for reporting: which early-bird rate (if any) the buyer got.
alter table public.orders add column early_bird_percent int;

-- The early-bird percentage running right now for a show, or null.
create function public.active_early_bird(p_event_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select e.early_bird_percent
  from public.events e
  where e.id = p_event_id
    and e.early_bird_percent is not null
    and now() < e.early_bird_ends_at
    and (e.early_bird_starts_at is null or now() >= e.early_bird_starts_at)
$$;

-- A category's price after any running early-bird discount, rounded to whole rupiah.
create function public.sale_price(p_price int, p_event_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.pct is null or p_price <= 0 then p_price
    else round(p_price * (100 - b.pct) / 100.0)::int
  end
  from (select public.active_early_bird(p_event_id) as pct) b
$$;

grant execute on function public.active_early_bird(uuid) to anon, authenticated;
grant execute on function public.sale_price(int, uuid) to anon, authenticated;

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

  select count(*), coalesce(sum(public.sale_price(t.price, p_event_id)), 0) into v_count, v_subtotal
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
    customer_email, customer_name, promo_code_id, promo_code, early_bird_percent
  )
  select
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_subtotal, v_discount, v_subtotal - v_discount,
    v_expires, v_mode,
    u.email,
    coalesce(p.full_name, nullif(trim(u.raw_user_meta_data ->> 'full_name'), '')),
    v_promo_id, v_promo_code, public.active_early_bird(p_event_id)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = v_uid
  returning * into v_order;

  insert into public.order_items (order_id, seat_id, tier_id, price)
  select v_order.id, es.seat_id, es.tier_id, public.sale_price(t.price, p_event_id)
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
