-- Phase 2: hold seats for 10 minutes while a customer checks out.
-- All seat state changes go through security definer functions; clients never update event_seats directly.

alter table public.event_seats
  add column held_by uuid references auth.users (id) on delete set null,
  add column held_until timestamptz;

create index event_seats_holder_idx on public.event_seats (event_id, held_by) where status = 'held';

-- Who holds a seat is private. Clients read seat state through get_seat_map instead.
revoke select on public.event_seats from anon, authenticated;
grant select (event_id, seat_id, tier_id, status) on public.event_seats to anon, authenticated;

-- A hold past held_until counts as available; rows are reclaimed lazily by hold_seats.
create function public.get_seat_map(p_event_id uuid)
returns table (
  seat_id uuid,
  section text,
  row_label text,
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
  order by s.row_label, s.seat_number
$$;

create function public.hold_seats(p_event_id uuid, p_seat_ids uuid[])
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

  -- Serialise holds per user and event so two tabs can't exceed the limit together.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_event_id::text, 0));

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

  -- Row locks make concurrent buyers queue here; the loser re-checks the WHERE and updates nothing.
  update public.event_seats
  set status = 'held', held_by = v_uid, held_until = v_until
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

  -- One timer for the whole basket.
  update public.event_seats
  set held_until = v_until
  where event_id = p_event_id and held_by = v_uid and status = 'held' and held_until > now();

  return v_until;
end;
$$;

-- p_seat_ids null releases every seat the caller holds for the event.
create function public.release_seats(p_event_id uuid, p_seat_ids uuid[] default null)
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
    and (p_seat_ids is null or seat_id = any (p_seat_ids));
  get diagnostics v_released = row_count;
  return v_released;
end;
$$;

-- Supabase's default privileges grant new functions to anon explicitly, so revoke from anon too.
revoke execute on function public.get_seat_map(uuid) from public;
revoke execute on function public.hold_seats(uuid, uuid[]) from public, anon;
revoke execute on function public.release_seats(uuid, uuid[]) from public, anon;

grant execute on function public.get_seat_map(uuid) to anon, authenticated;
grant execute on function public.hold_seats(uuid, uuid[]) to authenticated;
grant execute on function public.release_seats(uuid, uuid[]) to authenticated;
