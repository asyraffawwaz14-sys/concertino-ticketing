-- Phase 6: door check-in.
-- Staff (admin or crew) check tickets in by token. The ticket row is locked, so two scanners can't both
-- admit the same ticket. Passing the show being worked (p_event_id) rejects tickets for another show.
-- Every scan, successful or not, is written to check_ins for auditing.

create table public.check_ins (
  id bigint generated always as identity primary key,
  ticket_id uuid references public.tickets (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  token_tail text,
  result text not null check (result in ('checked_in', 'already_used', 'void', 'invalid', 'wrong_event', 'undone')),
  staff_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index check_ins_event_idx on public.check_ins (event_id, created_at desc);

alter table public.check_ins enable row level security;

create policy "Staff read check-in log"
  on public.check_ins for select
  to authenticated
  using (public.is_staff());

-- No write policies: rows come only from the functions below.

create function public.check_in_ticket(p_token text, p_event_id uuid default null)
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
    'guest', (select coalesce(o.customer_name, o.customer_email) from public.orders o where o.id = v_ticket.order_id),
    'invitation', (select o.payment_type = 'invitation' from public.orders o where o.id = v_ticket.order_id),
    'show', (select coalesce(e.subtitle, e.title) from public.events e where e.id = v_ticket.event_id)
  );
end;
$$;

-- Admins can reverse a mistaken check-in.
create function public.undo_check_in(p_ticket_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  update public.tickets
  set status = 'valid', checked_in_at = null, checked_in_by = null
  where id = p_ticket_id and status = 'used'
  returning event_id into v_event;

  if v_event is null then
    return false;
  end if;

  insert into public.check_ins (ticket_id, event_id, result, staff_id)
  values (p_ticket_id, v_event, 'undone', (select auth.uid()));
  return true;
end;
$$;

revoke execute on function public.check_in_ticket(text, uuid) from public, anon;
revoke execute on function public.undo_check_in(uuid) from public, anon;
grant execute on function public.check_in_ticket(text, uuid) to authenticated;
grant execute on function public.undo_check_in(uuid) to authenticated;
