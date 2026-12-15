-- Every ticket can be in its own guest's name. Buyers enter the names at checkout and can change them
-- until the guest has arrived; admins can always change them. The name lives on the order item, so it
-- exists before payment and disappears with the order.

alter table public.order_items
  add column guest_name text check (length(guest_name) between 1 and 120);

-- Names admins already wrote in the seat list move to the order item. seat_guests then only holds
-- names for blocked seats, which have no order.
update public.order_items oi
set guest_name = g.guest_name
from public.seat_guests g
join public.tickets t on t.id = g.ticket_id
where oi.order_id = t.order_id and oi.seat_id = t.seat_id;

delete from public.seat_guests where ticket_id is not null;
alter table public.seat_guests drop column ticket_id;  -- also drops the old unique constraint
alter table public.seat_guests add unique (event_id, seat_id);

create or replace function public.forget_blocked_seat_guest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.seat_guests where event_id = old.event_id and seat_id = old.seat_id;
  return null;
end;
$$;

-- p_names: {"<seat id>": "<name>"}. An empty name clears it. Returns how many seats were updated;
-- for buyers, seats whose guest already arrived are skipped.
create function public.set_ticket_names(p_order_id uuid, p_names jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin boolean := public.is_admin();
  v_updated int;
begin
  if not exists (
    select 1 from public.orders o
    where o.id = p_order_id and o.status in ('pending', 'paid')
      and (v_admin or o.user_id = (select auth.uid()))
  ) then
    raise exception 'order_not_editable';
  end if;

  update public.order_items oi
  set guest_name = nullif(left(trim(n.value), 120), '')
  from jsonb_each_text(p_names) n
  where oi.order_id = p_order_id and oi.seat_id::text = n.key
    and (v_admin or not exists (
      select 1 from public.tickets t
      where t.order_id = oi.order_id and t.seat_id = oi.seat_id and t.status = 'used'
    ));
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke execute on function public.set_ticket_names(uuid, jsonb) from public, anon;
grant execute on function public.set_ticket_names(uuid, jsonb) to authenticated;

-- The name on a ticket, readable through the API as tickets.guest_name. Crew can't read orders, so this
-- looks the name up for them. Only staff see the "for" label of an invitation code.
create function public.guest_name(p_ticket public.tickets)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    oi.guest_name,
    case when o.payment_type = 'invitation' and public.is_staff() then p.label end,
    o.customer_name,
    o.customer_email
  )
  from public.tickets t
  join public.orders o on o.id = t.order_id
  left join public.order_items oi on oi.order_id = t.order_id and oi.seat_id = t.seat_id
  left join public.promo_codes p on p.id = o.promo_code_id
  where t.id = p_ticket.id
    and (t.user_id = (select auth.uid()) or public.is_staff() or (select auth.role()) = 'service_role')
$$;

revoke execute on function public.guest_name(public.tickets) from public, anon;
grant execute on function public.guest_name(public.tickets) to authenticated, service_role;

create or replace function public.staff_seat_list(p_event_id uuid)
returns table (
  seat_id uuid, row_label text, row_order int, seat_number int, tier text, tier_color text,
  status text, ticket_id uuid, checked_in_at timestamptz, order_code text, buyer_name text,
  buyer_email text, invitation boolean, promo_code text, promo_label text, guest_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'not_staff';
  end if;

  return query
  select
    s.id, s.row_label, s.row_order, s.seat_number, tt.name, tt.color,
    case
      when t.status = 'used' then 'checked_in'
      when es.status = 'held' and es.held_until <= now() then 'available'
      else es.status::text
    end,
    t.id, t.checked_in_at, o.code, o.customer_name, o.customer_email,
    coalesce(o.payment_type = 'invitation', false), o.promo_code, p.label,
    coalesce(oi.guest_name, g.guest_name)
  from public.event_seats es
  join public.seats s on s.id = es.seat_id
  join public.ticket_tiers tt on tt.id = es.tier_id
  left join public.tickets t on t.event_id = es.event_id and t.seat_id = es.seat_id and t.status <> 'void'
  left join public.orders o on o.id = coalesce(
    t.order_id, case when es.status = 'sold' or es.held_until > now() then es.order_id end)
  left join public.order_items oi on oi.order_id = o.id and oi.seat_id = es.seat_id
  left join public.promo_codes p on p.id = o.promo_code_id
  left join public.seat_guests g on g.event_id = es.event_id and g.seat_id = es.seat_id and es.status = 'blocked'
  where es.event_id = p_event_id
  order by s.row_order, s.row_label, s.seat_number;
end;
$$;

create or replace function public.admin_set_seat_guest(p_event_id uuid, p_seat_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(left(trim(coalesce(p_name, '')), 120), '');
  v_order uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  select t.order_id into v_order from public.tickets t
  where t.event_id = p_event_id and t.seat_id = p_seat_id and t.status <> 'void';

  if v_order is not null then
    update public.order_items oi set guest_name = v_name
    where oi.order_id = v_order and oi.seat_id = p_seat_id;
    return;
  end if;

  if not exists (
    select 1 from public.event_seats es
    where es.event_id = p_event_id and es.seat_id = p_seat_id and es.status = 'blocked'
  ) then
    raise exception 'seat_not_taken';
  end if;

  if v_name is null then
    delete from public.seat_guests g where g.event_id = p_event_id and g.seat_id = p_seat_id;
    return;
  end if;

  insert into public.seat_guests (event_id, seat_id, guest_name, updated_by)
  values (p_event_id, p_seat_id, v_name, (select auth.uid()))
  on conflict (event_id, seat_id)
  do update set guest_name = excluded.guest_name, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

-- Same as before, but the door sees the name on the ticket instead of the buyer's.
create or replace function public.check_in_ticket(p_token text, p_event_id uuid default null)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ticket public.tickets;
  v_result text;
  v_token text := lower(trim(coalesce(p_token, '')));
begin
  if not public.is_staff() then
    raise exception 'not_staff';
  end if;

  select * into v_ticket from public.tickets where token = v_token for update;

  if v_ticket.id is null then
    v_result := 'invalid';
  elsif p_event_id is not null and v_ticket.event_id <> p_event_id then
    v_result := 'wrong_event';
  elsif v_ticket.status = 'void' then
    v_result := 'void';
  elsif v_ticket.status = 'used' then
    v_result := 'already_used';
  else
    update public.tickets
    set status = 'used', checked_in_at = now(), checked_in_by = v_uid
    where id = v_ticket.id
    returning * into v_ticket;
    v_result := 'checked_in';
  end if;

  insert into public.check_ins (ticket_id, event_id, token_tail, result, staff_id)
  values (v_ticket.id, coalesce(v_ticket.event_id, p_event_id), right(v_token, 6), v_result, v_uid);

  return json_build_object(
    'result', v_result,
    'ticket_id', v_ticket.id,
    'checked_in_at', v_ticket.checked_in_at,
    'seat', (select s.row_label || s.seat_number from public.seats s where s.id = v_ticket.seat_id),
    'tier', (select t.name from public.ticket_tiers t where t.id = v_ticket.tier_id),
    'tier_color', (select t.color from public.ticket_tiers t where t.id = v_ticket.tier_id),
    'guest', public.guest_name(v_ticket),
    'invitation', (select o.payment_type = 'invitation' from public.orders o where o.id = v_ticket.order_id),
    'show', (select coalesce(e.subtitle, e.title) from public.events e where e.id = v_ticket.event_id)
  );
end;
$$;
