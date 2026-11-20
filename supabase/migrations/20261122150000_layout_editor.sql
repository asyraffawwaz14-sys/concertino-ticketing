-- Admin layout editor: categories per row, deleting unused categories, and seat counts per row.
-- Rows that have sold, held or ticketed seats are never changed, so existing buyers are safe.
-- Seat changes apply to the venue, i.e. to every show held there.

-- Assign a category to every free seat in a row for one show.
create function public.admin_assign_row_tier(p_event_id uuid, p_row_label text, p_tier_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed int;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  if not exists (select 1 from public.ticket_tiers where id = p_tier_id and event_id = p_event_id) then
    raise exception 'tier_not_in_event';
  end if;

  update public.event_seats es
  set tier_id = p_tier_id
  from public.seats s
  where s.id = es.seat_id
    and es.event_id = p_event_id
    and s.row_label = p_row_label
    and es.order_id is null
    and (es.status in ('available', 'blocked') or (es.status = 'held' and es.held_until <= now()));
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

-- Delete a category nobody uses (no seats, orders or tickets).
create function public.admin_delete_tier(p_tier_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  if exists (select 1 from public.event_seats where tier_id = p_tier_id)
     or exists (select 1 from public.order_items where tier_id = p_tier_id)
     or exists (select 1 from public.tickets where tier_id = p_tier_id) then
    raise exception 'tier_in_use';
  end if;
  delete from public.ticket_tiers where id = p_tier_id;
end;
$$;

create function public.row_in_use(p_venue_id uuid, p_row_label text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.seats s
    where s.venue_id = p_venue_id and s.row_label = p_row_label
      and (
        exists (select 1 from public.order_items oi where oi.seat_id = s.id)
        or exists (select 1 from public.tickets t where t.seat_id = s.id)
        or exists (
          select 1 from public.event_seats es
          where es.seat_id = s.id
            and (es.status = 'sold' or es.order_id is not null or (es.status = 'held' and es.held_until > now()))
        )
      )
  )
$$;

-- Create or rebuild a row: p_left seats numbered 1..p_left, then p_right seats numbered after them.
-- A row with p_right = 0 is a single block (the VVIP row keeps its own styling).
-- Each show at the venue keeps the row's current category; a new row gets the show's last category.
create function public.admin_set_row(p_venue_id uuid, p_row_label text, p_row_order int, p_left int, p_right int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text := upper(trim(p_row_label));
  v_single_section text;
  v_events uuid[];
  v_tiers uuid[];
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  if v_label !~ '^[A-Z0-9]{1,6}$' then
    raise exception 'invalid_row_label';
  end if;
  if p_left < 0 or p_right < 0 or p_left > 40 or p_right > 40 or p_left + p_right = 0 then
    raise exception 'invalid_seat_count';
  end if;
  if public.row_in_use(p_venue_id, v_label) then
    raise exception 'row_in_use';
  end if;

  -- Remember each show's category for this row before rebuilding it.
  select array_agg(e.id),
         array_agg(coalesce(
           (select es.tier_id from public.event_seats es join public.seats s on s.id = es.seat_id
             where es.event_id = e.id and s.venue_id = p_venue_id and s.row_label = v_label limit 1),
           (select t.id from public.ticket_tiers t where t.event_id = e.id
             order by t.invitation_only, t.sort_order desc limit 1)
         ))
  into v_events, v_tiers
  from public.events e
  where e.venue_id = p_venue_id;

  delete from public.seats where venue_id = p_venue_id and row_label = v_label;  -- event_seats cascade

  v_single_section := case when v_label = 'VVIP' then 'VVIP' else 'Center' end;

  insert into public.seats (venue_id, section, row_label, row_order, seat_number)
  select p_venue_id,
         case when p_right = 0 then v_single_section when n <= p_left then 'Left' else 'Right' end,
         v_label, p_row_order, n
  from generate_series(1, p_left + p_right) as n;

  insert into public.event_seats (event_id, seat_id, tier_id)
  select rt.event_id, s.id, rt.tier_id
  from unnest(v_events, v_tiers) as rt (event_id, tier_id)
  join public.seats s on s.venue_id = p_venue_id and s.row_label = v_label
  where rt.tier_id is not null;

  return p_left + p_right;
end;
$$;

create function public.admin_delete_row(p_venue_id uuid, p_row_label text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  if public.row_in_use(p_venue_id, p_row_label) then
    raise exception 'row_in_use';
  end if;
  delete from public.seats where venue_id = p_venue_id and row_label = p_row_label;
end;
$$;

revoke execute on function public.admin_assign_row_tier(uuid, text, uuid) from public, anon;
revoke execute on function public.admin_delete_tier(uuid) from public, anon;
revoke execute on function public.row_in_use(uuid, text) from public, anon;
revoke execute on function public.admin_set_row(uuid, text, int, int, int) from public, anon;
revoke execute on function public.admin_delete_row(uuid, text) from public, anon;
grant execute on function public.admin_assign_row_tier(uuid, text, uuid) to authenticated;
grant execute on function public.admin_delete_tier(uuid) to authenticated;
grant execute on function public.row_in_use(uuid, text) to authenticated;
grant execute on function public.admin_set_row(uuid, text, int, int, int) to authenticated;
grant execute on function public.admin_delete_row(uuid, text) to authenticated;
