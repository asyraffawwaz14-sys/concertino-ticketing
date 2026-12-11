-- KOL codes don't combine with other offers: the code applies to list prices, and the early bird, group
-- offer and "buy X get Y free" are ignored for that order. Other code types still apply on top of offers.

drop function public.held_seat_prices(uuid, uuid);

create function public.held_seat_prices(p_event_id uuid, p_uid uuid, p_code text)
returns table (seat_id uuid, tier_id uuid, price int, early int, grp int, free_seats int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count int;
  v_early int;
  v_group int;
  v_pct int;
  v_buy int;
  v_free int;
  v_k int := 0;
  v_pct_total int;
  v_bundle_total int;
begin
  select count(*) into v_count
  from public.event_seats es
  where es.event_id = p_event_id and es.held_by = p_uid and es.status = 'held' and es.held_until > now();

  -- A KOL code is the whole deal: list prices, no early bird, group offer or bundle.
  if not exists (select 1 from public.promo_codes pc where pc.code = upper(trim(p_code)) and pc.category = 'kol') then
    v_early := public.active_early_bird(p_event_id);
    v_group := public.group_percent_for(p_event_id, v_count);
    select e.bundle_buy, e.bundle_free into v_buy, v_free from public.events e where e.id = p_event_id;
  end if;
  v_pct := nullif(greatest(coalesce(v_early, 0), coalesce(v_group, 0)), 0);
  if coalesce(v_group, 0) > coalesce(v_early, 0) then v_early := null; else v_group := null; end if;

  if v_buy is not null then
    v_k := (v_count / (v_buy + v_free)) * v_free;
  end if;

  select coalesce(sum(public.discounted_price(t.price, v_pct)), 0),
         coalesce(sum(t.price), 0)
  into v_pct_total, v_bundle_total
  from public.event_seats es join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = p_uid and es.status = 'held' and es.held_until > now();

  if v_k > 0 then
    select v_bundle_total - coalesce(sum(x.price), 0) into v_bundle_total
    from (
      select t.price from public.event_seats es join public.ticket_tiers t on t.id = es.tier_id
      where es.event_id = p_event_id and es.held_by = p_uid and es.status = 'held' and es.held_until > now() and t.price > 0
      order by t.price, es.seat_id
      limit v_k
    ) x;
  end if;

  if v_k > 0 and v_bundle_total < v_pct_total then
    return query
      select r.seat_id, r.tier_id, case when r.rn <= v_k then 0 else r.price end, null::int, null::int, v_k
      from (
        select es.seat_id, es.tier_id, t.price,
               case when t.price > 0 then row_number() over (partition by t.price > 0 order by t.price, es.seat_id) else 2147483647 end as rn
        from public.event_seats es join public.ticket_tiers t on t.id = es.tier_id
        where es.event_id = p_event_id and es.held_by = p_uid and es.status = 'held' and es.held_until > now()
      ) r;
  else
    return query
      select es.seat_id, es.tier_id, public.discounted_price(t.price, v_pct), v_early, v_group, null::int
      from public.event_seats es join public.ticket_tiers t on t.id = es.tier_id
      where es.event_id = p_event_id and es.held_by = p_uid and es.status = 'held' and es.held_until > now();
  end if;
end;
$$;

revoke execute on function public.held_seat_prices(uuid, uuid, text) from public, anon, authenticated;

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
  v_bundle int;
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

  create temp table if not exists pg_temp.order_prices (seat_id uuid, tier_id uuid, price int, early int, grp int, free_seats int) on commit drop;
  truncate pg_temp.order_prices;
  insert into pg_temp.order_prices select * from public.held_seat_prices(p_event_id, v_uid, p_promo_code);

  select count(*), coalesce(sum(price), 0), max(early), max(grp), max(free_seats)
  into v_count, v_subtotal, v_early, v_group, v_bundle
  from pg_temp.order_prices;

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
      select 1 from pg_temp.order_prices op join public.ticket_tiers t on t.id = op.tier_id where t.invitation_only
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
    customer_email, customer_name, promo_code_id, promo_code, early_bird_percent, group_percent, bundle_free_seats
  )
  select
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_subtotal, v_discount, v_subtotal - v_discount,
    v_expires, v_mode,
    u.email,
    coalesce(p.full_name, nullif(trim(u.raw_user_meta_data ->> 'full_name'), '')),
    v_promo_id, v_promo_code, v_early, v_group, v_bundle
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = v_uid
  returning * into v_order;

  insert into public.order_items (order_id, seat_id, tier_id, price)
  select v_order.id, op.seat_id, op.tier_id, op.price from pg_temp.order_prices op;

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

create or replace function public.check_promo(p_event_id uuid, p_code text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count int;
  v_subtotal int;
  r record;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select count(*), coalesce(sum(price), 0) into v_count, v_subtotal
  from public.held_seat_prices(p_event_id, v_uid, p_code);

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
