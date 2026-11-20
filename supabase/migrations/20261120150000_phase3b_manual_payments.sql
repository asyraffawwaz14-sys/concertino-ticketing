-- Phase 3b: manual payment (bank transfer / QRIS) confirmed by an admin, as a fallback while the
-- payment gateways are under review. Admins switch payment_settings.mode to 'midtrans' later.
--
-- Manual flow: create_order locks seats for manual_window_minutes → buyer uploads a transfer proof
-- (submit_payment_proof extends the lock to 48 hours) → an admin approves or rejects (review_order),
-- which reuses finalize_order to mark seats sold or release them.

create type public.payment_mode as enum ('manual', 'midtrans');

-- Single-row settings table.
create table public.payment_settings (
  id boolean primary key default true check (id),
  mode public.payment_mode not null default 'manual',
  manual_window_minutes int not null default 60 check (manual_window_minutes between 15 and 1440),
  bank_name text,
  account_number text,
  account_holder text,
  qris_path text,
  instructions text,
  updated_at timestamptz not null default now()
);

insert into public.payment_settings default values;

create trigger payment_settings_touch_updated_at
  before update on public.payment_settings
  for each row execute function public.touch_updated_at();

alter table public.payment_settings enable row level security;

create policy "Signed-in users read payment settings"
  on public.payment_settings for select
  to authenticated
  using (true);

create policy "Admins update payment settings"
  on public.payment_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.orders
  add column payment_method public.payment_mode not null default 'midtrans',
  add column customer_email text,
  add column customer_name text,
  add column proof_path text,
  add column proof_uploaded_at timestamptz,
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_note text;

-- ---------------------------------------------------------------------------
-- create_order: payment window and method now come from payment_settings.
-- ---------------------------------------------------------------------------

create or replace function public.create_order(p_event_id uuid)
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
  v_total int;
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
    return v_order;
  end if;

  select count(*), coalesce(sum(t.price), 0) into v_count, v_total
  from public.event_seats es
  join public.ticket_tiers t on t.id = es.tier_id
  where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now();

  if v_count = 0 then
    raise exception 'no_held_seats';
  end if;

  insert into public.orders (code, user_id, event_id, total, expires_at, payment_method, customer_email, customer_name)
  select
    'CJ-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    v_uid, p_event_id, v_total, v_expires, v_mode,
    u.email,
    coalesce(p.full_name, nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''))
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

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Manual payments
-- ---------------------------------------------------------------------------

-- The buyer uploads the proof to storage first (payment-proofs/<user id>/...), then records it here.
-- Uploading keeps the seats locked for 48 hours so an admin has time to check the transfer.
create function public.submit_payment_proof(p_order_id uuid, p_path text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_until timestamptz := now() + interval '48 hours';
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_path is null or p_path not like v_uid::text || '/%' then
    raise exception 'invalid_proof_path';
  end if;

  update public.orders
  set proof_path = p_path, proof_uploaded_at = now(), expires_at = greatest(expires_at, v_until)
  where id = p_order_id
    and user_id = v_uid
    and status = 'pending'
    and payment_method = 'manual'
    and expires_at > now();
  if not found then
    raise exception 'order_not_payable';
  end if;

  update public.event_seats
  set held_until = greatest(held_until, v_until)
  where order_id = p_order_id and status = 'held';

  return v_until;
end;
$$;

-- Admin approves (seats become sold) or rejects (seats released) a manual payment.
create function public.review_order(p_order_id uuid, p_approve boolean, p_note text default null)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  select code into v_code from public.orders where id = p_order_id;
  if not found then
    raise exception 'order_not_found';
  end if;

  update public.orders
  set reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = nullif(trim(p_note), '')
  where id = p_order_id;

  return public.finalize_order(
    v_code,
    case when p_approve then 'paid' else 'failed' end::public.order_status,
    'manual_transfer'
  );
end;
$$;

revoke execute on function public.submit_payment_proof(uuid, text) from public, anon;
revoke execute on function public.review_order(uuid, boolean, text) from public, anon;
grant execute on function public.submit_payment_proof(uuid, text) to authenticated;
grant execute on function public.review_order(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: a public bucket for the QRIS image, a private one for transfer proofs.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('payment-assets', 'payment-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('payment-proofs', 'payment-proofs', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "Admins manage payment assets"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'payment-assets' and public.is_admin())
  with check (bucket_id = 'payment-assets' and public.is_admin());

create policy "Users upload own payment proofs"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'payment-proofs' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users read own payment proofs, admins read all"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'payment-proofs'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin())
  );
