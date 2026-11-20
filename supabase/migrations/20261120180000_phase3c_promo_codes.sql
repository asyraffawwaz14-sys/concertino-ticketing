-- Phase 3c: promo and invitation codes.
-- Admins create codes (KOL, sponsor, media, invitation, promo). Buyers enter a code before checkout;
-- create_order applies the discount, and a 100% code books the seats immediately with no payment.
-- Every redemption is an order linked to its code, so invitations are tracked like sales.

create type public.promo_kind as enum ('percent', 'fixed', 'free');

create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{3,32}$'),
  label text not null,
  category text not null default 'promo' check (category in ('invitation', 'kol', 'sponsor', 'media', 'promo')),
  kind public.promo_kind not null,
  value int not null default 0 check (value >= 0),
  event_id uuid references public.events (id) on delete cascade,
  max_uses int check (max_uses > 0),
  max_seats_per_order int check (max_seats_per_order between 1 and 20),
  one_per_user boolean not null default true,
  valid_until timestamptz,
  active boolean not null default true,
  notes text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'percent' or value between 1 and 100)
);

alter table public.promo_codes enable row level security;

-- Codes are secret: only admins read them directly. Buyers validate through check_promo.
create policy "Admins manage promo codes"
  on public.promo_codes for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.orders
  add column subtotal int,
  add column discount int not null default 0 check (discount >= 0),
  add column promo_code_id uuid references public.promo_codes (id) on delete set null,
  add column promo_code text;

update public.orders set subtotal = total where subtotal is null;
alter table public.orders alter column subtotal set not null;

create index orders_promo_idx on public.orders (promo_code_id) where promo_code_id is not null;

-- ---------------------------------------------------------------------------
-- Internal: validate a code for the caller and compute the discount. Raises a promo_* error code.
-- p_lock serialises redemptions of the same code so max_uses can't be exceeded by concurrent buyers.
-- ---------------------------------------------------------------------------

create function public.resolve_promo(p_event_id uuid, p_code text, p_seat_count int, p_subtotal int, p_lock boolean default false)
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

revoke execute on function public.resolve_promo(uuid, text, int, int, boolean) from public, anon, authenticated;

-- Preview a code against the caller's currently held seats (used by the seat map before checkout).
create function public.check_promo(p_event_id uuid, p_code text)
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

  select count(*), coalesce(sum(t.price), 0) into v_count, v_subtotal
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

-- ---------------------------------------------------------------------------
-- create_order now takes an optional promo code. A zero total books the seats immediately.
-- ---------------------------------------------------------------------------

drop function public.create_order(uuid);

create function public.create_order(p_event_id uuid, p_promo_code text default null)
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

-- Buyers can cancel their own unpaid manual-transfer order (before sending a proof) to free the seats,
-- e.g. to restart checkout with a promo code.
create function public.cancel_my_order(p_order_id uuid)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  select code into v_code
  from public.orders
  where id = p_order_id
    and user_id = (select auth.uid())
    and status = 'pending'
    and payment_method = 'manual'
    and proof_uploaded_at is null;
  if not found then
    raise exception 'order_not_cancellable';
  end if;

  return public.finalize_order(v_code, 'cancelled', null);
end;
$$;

revoke execute on function public.check_promo(uuid, text) from public, anon;
revoke execute on function public.create_order(uuid, text) from public, anon;
revoke execute on function public.cancel_my_order(uuid) from public, anon;
grant execute on function public.check_promo(uuid, text) to authenticated;
grant execute on function public.create_order(uuid, text) to authenticated;
grant execute on function public.cancel_my_order(uuid) to authenticated;
