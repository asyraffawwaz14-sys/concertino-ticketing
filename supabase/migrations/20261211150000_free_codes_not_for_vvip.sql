-- Free codes (KOL, invitation, sponsor, media) can't claim VVIP seats unless "Can claim VVIP" is ticked.

create or replace function public.resolve_promo(p_event_id uuid, p_code text, p_seat_count int, p_subtotal int, p_lock boolean default false)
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

  -- Invitation-only seats (VVIP) need a free code that is explicitly allowed to claim them.
  if exists (
    select 1
    from public.event_seats es
    join public.ticket_tiers t on t.id = es.tier_id
    where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now()
      and t.invitation_only
  ) and not (v.kind = 'free' and v.includes_vvip) then
    raise exception 'promo_not_for_vvip';
  end if;

  -- VVIP is on general sale now, so invitation_only no longer protects it: a free code still needs
  -- includes_vvip to claim VVIP seats. Discount codes can be used on them.
  if v.kind = 'free' and not v.includes_vvip and exists (
    select 1
    from public.event_seats es
    join public.ticket_tiers t on t.id = es.tier_id
    where es.event_id = p_event_id and es.held_by = v_uid and es.status = 'held' and es.held_until > now()
      and t.name ilike 'VVIP%'
  ) then
    raise exception 'promo_not_for_vvip';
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
