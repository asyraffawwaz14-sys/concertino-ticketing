-- Phase 5b: admin event editor support.
-- * An event can't be published while any paid (non-invitation) category still has no price.
-- * Admins block seats (crew, camera, broken seats) and unblock them through admin_block_seats;
--   held, in-checkout and sold seats are never touched.

create function public.guard_event_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and exists (
    select 1 from public.ticket_tiers t
    where t.event_id = new.id and not t.invitation_only and t.price <= 0
  ) then
    raise exception 'unpriced_tiers';
  end if;
  return new;
end;
$$;

create trigger events_guard_publish
  before insert or update of status on public.events
  for each row execute function public.guard_event_publish();

-- Prices of a published event can't drop to zero either.
create function public.guard_tier_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.invitation_only and new.price <= 0 and exists (
    select 1 from public.events e where e.id = new.event_id and e.status = 'published'
  ) then
    raise exception 'unpriced_tiers';
  end if;
  return new;
end;
$$;

create trigger ticket_tiers_guard_price
  before insert or update of price, invitation_only on public.ticket_tiers
  for each row execute function public.guard_tier_price();

-- Block or unblock seats. Returns how many seats changed; seats that are held, in checkout or sold
-- are skipped. A hold that already lapsed counts as available.
create function public.admin_block_seats(p_event_id uuid, p_seat_ids uuid[], p_block boolean)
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

  if p_block then
    update public.event_seats
    set status = 'blocked', held_by = null, held_until = null, order_id = null
    where event_id = p_event_id
      and seat_id = any (p_seat_ids)
      and (status = 'available' or (status = 'held' and held_until <= now()));
  else
    update public.event_seats
    set status = 'available'
    where event_id = p_event_id
      and seat_id = any (p_seat_ids)
      and status = 'blocked';
  end if;

  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

revoke execute on function public.admin_block_seats(uuid, uuid[], boolean) from public, anon;
grant execute on function public.admin_block_seats(uuid, uuid[], boolean) to authenticated;
