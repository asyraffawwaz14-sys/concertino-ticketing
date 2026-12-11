-- Seat list for admins and crew: who sits in every seat, so guests who forgot their e-ticket can be
-- found by name. Each seat can also carry its own guest name, because one order often covers several
-- people and blocked seats have no order at all.

create table public.seat_guests (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete cascade,
  -- The ticket the name was written for; null for a blocked seat. A name never carries over to the
  -- next buyer, because it only shows while this ticket is the live one for the seat.
  ticket_id uuid references public.tickets (id) on delete cascade,
  guest_name text not null check (length(guest_name) between 1 and 120),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique nulls not distinct (event_id, seat_id, ticket_id)
);

-- Personal data: no policies, so it is reachable only through the functions below.
alter table public.seat_guests enable row level security;
revoke all on public.seat_guests from anon, authenticated;

-- Releasing a blocked seat forgets the name written on it.
create function public.forget_blocked_seat_guest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.seat_guests
  where event_id = old.event_id and seat_id = old.seat_id and ticket_id is null;
  return null;
end;
$$;

revoke execute on function public.forget_blocked_seat_guest() from public, anon, authenticated;

create trigger event_seats_forget_blocked_guest
  after update of status on public.event_seats
  for each row when (old.status = 'blocked' and new.status <> 'blocked')
  execute function public.forget_blocked_seat_guest();

create function public.staff_seat_list(p_event_id uuid)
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
    coalesce(o.payment_type = 'invitation', false), o.promo_code, p.label, g.guest_name
  from public.event_seats es
  join public.seats s on s.id = es.seat_id
  join public.ticket_tiers tt on tt.id = es.tier_id
  left join public.tickets t on t.event_id = es.event_id and t.seat_id = es.seat_id and t.status <> 'void'
  left join public.orders o on o.id = coalesce(
    t.order_id, case when es.status = 'sold' or es.held_until > now() then es.order_id end)
  left join public.promo_codes p on p.id = o.promo_code_id
  left join public.seat_guests g on g.event_id = es.event_id and g.seat_id = es.seat_id
    and (g.ticket_id = t.id or (g.ticket_id is null and t.id is null and es.status = 'blocked'))
  where es.event_id = p_event_id
  order by s.row_order, s.row_label, s.seat_number;
end;
$$;

-- An empty name clears it, and the seat falls back to the buyer's name.
create function public.admin_set_seat_guest(p_event_id uuid, p_seat_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(trim(coalesce(p_name, '')), 120);
  v_ticket uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  select t.id into v_ticket from public.tickets t
  where t.event_id = p_event_id and t.seat_id = p_seat_id and t.status <> 'void';

  if v_ticket is null and not exists (
    select 1 from public.event_seats es
    where es.event_id = p_event_id and es.seat_id = p_seat_id and es.status = 'blocked'
  ) then
    raise exception 'seat_not_taken';
  end if;

  if v_name = '' then
    delete from public.seat_guests g
    where g.event_id = p_event_id and g.seat_id = p_seat_id and g.ticket_id is not distinct from v_ticket;
    return;
  end if;

  insert into public.seat_guests (event_id, seat_id, ticket_id, guest_name, updated_by)
  values (p_event_id, p_seat_id, v_ticket, v_name, (select auth.uid()))
  on conflict (event_id, seat_id, ticket_id)
  do update set guest_name = excluded.guest_name, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke execute on function public.staff_seat_list(uuid) from public, anon;
revoke execute on function public.admin_set_seat_guest(uuid, uuid, text) from public, anon;
grant execute on function public.staff_seat_list(uuid) to authenticated;
grant execute on function public.admin_set_seat_guest(uuid, uuid, text) to authenticated;
