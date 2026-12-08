-- Shoemaker Auditorium: the real floor plan (8 Dec 2026). Applies to both shows at the venue.
--   VVIP  : 14 seats split by the centre aisle, 1–7 left | 8–14 right
--   A–J   : 10 left (1–10) | 10 right (11–20). Numbers line up by column, so short rows skip the wall seats:
--           G left 3–10 (pillar), H left 2–10, I right 11–19. No FOH desk any more (J has 17–20 again).
--   => 14 + 200 − 4 = 210 seats. Categories per row are unchanged.
-- Paid orders whose seats would end up split by the aisle move to the neighbouring seat (same category):
--   CJ-261130-7E2573  VVIP 8 → VVIP 6   (pair becomes VVIP 6–7)
--   CJ-261130-968955  A11    → A5       (group becomes A5–A10)
--   CJ-261129-6B7AA0  G11    → G9       (pair becomes G9–G10)
-- Ticket tokens (QR codes) stay the same; only the seat they point to changes.
-- Run once, as one transaction. It stops without changing anything if a seat isn't in the expected state.

begin;

do $$
declare
  v_venue uuid := (select id from public.venues where name = 'Shoemaker Auditorium');
  v_event uuid := (select id from public.events where slug = 'december-2026-evening');
  m record;
  v_order uuid;
  v_from uuid;
  v_to uuid;
begin
  -- 1. Move the three paid seats.
  for m in select * from (values
    ('CJ-261130-7E2573', 'VVIP', 8,  6),
    ('CJ-261130-968955', 'A',    11, 5),
    ('CJ-261129-6B7AA0', 'G',    11, 9)
  ) as t (code, row_label, from_no, to_no) loop
    select id into strict v_order from public.orders where code = m.code and status = 'paid';
    select id into strict v_from from public.seats where venue_id = v_venue and row_label = m.row_label and seat_number = m.from_no;
    select id into strict v_to   from public.seats where venue_id = v_venue and row_label = m.row_label and seat_number = m.to_no;

    if not exists (select 1 from public.event_seats where event_id = v_event and seat_id = v_from and order_id = v_order and status = 'sold') then
      raise exception '% is not sold to %', m.row_label || m.from_no, m.code;
    end if;
    if exists (select 1 from public.event_seats where event_id = v_event and seat_id = v_to
                and (status = 'sold' or order_id is not null or (status = 'held' and held_until > now()))) then
      raise exception '% is taken', m.row_label || m.to_no;
    end if;
    if exists (select 1 from public.tickets where seat_id = v_to and status <> 'void') then
      raise exception '% already has a ticket', m.row_label || m.to_no;
    end if;

    update public.event_seats dst
    set status = 'sold', order_id = v_order, held_by = src.held_by, held_until = null
    from public.event_seats src
    where dst.event_id = v_event and dst.seat_id = v_to
      and src.event_id = v_event and src.seat_id = v_from;
    update public.event_seats set status = 'available', order_id = null, held_by = null, held_until = null
    where event_id = v_event and seat_id = v_from;
    update public.order_items set seat_id = v_to where order_id = v_order and seat_id = v_from;
    update public.tickets set seat_id = v_to where order_id = v_order and seat_id = v_from;
  end loop;

  -- 2. Blocks: VVIP splits 7 | 7; in A–J seat 11 joins the right block.
  update public.seats set section = case when seat_number <= 7 then 'Left' else 'Right' end
  where venue_id = v_venue and row_label = 'VVIP';
  update public.seats set section = case when seat_number <= 10 then 'Left' else 'Right' end
  where venue_id = v_venue and row_label <> 'VVIP';

  -- 3. Seats that don't exist in the hall. Refuse if anything ever referenced them.
  if exists (
    select 1 from public.seats s
    where s.venue_id = v_venue
      and (s.row_label, s.seat_number) in (('G', 1), ('G', 2), ('H', 1), ('I', 20))
      and (exists (select 1 from public.order_items oi where oi.seat_id = s.id)
        or exists (select 1 from public.tickets t where t.seat_id = s.id)
        or exists (select 1 from public.event_seats es where es.seat_id = s.id
                    and (es.status = 'sold' or es.order_id is not null or (es.status = 'held' and es.held_until > now()))))
  ) then
    raise exception 'A seat to be removed is in use';
  end if;
  delete from public.seats
  where venue_id = v_venue and (row_label, seat_number) in (('G', 1), ('G', 2), ('H', 1), ('I', 20));

  -- 4. Row J gets its last four seats back (the FOH desk is gone), in each show's row-J category.
  insert into public.seats (venue_id, section, row_label, row_order, seat_number)
  select v_venue, 'Right', 'J', 10, n from generate_series(17, 20) as n
  on conflict do nothing;

  insert into public.event_seats (event_id, seat_id, tier_id)
  select e.id, s.id,
         (select es.tier_id from public.event_seats es join public.seats j on j.id = es.seat_id
           where es.event_id = e.id and j.venue_id = v_venue and j.row_label = 'J' and j.seat_number = 16)
  from public.events e
  join public.seats s on s.venue_id = v_venue and s.row_label = 'J' and s.seat_number between 17 and 20
  where e.venue_id = v_venue
  on conflict (event_id, seat_id) do nothing;

  update public.venues set layout = '{"markers": []}'::jsonb where id = v_venue;
end $$;

commit;

-- Check: expect 210 seats, rows as in the header.
select row_label,
       count(*) filter (where section = 'Left')  as left_seats,
       count(*) filter (where section = 'Right') as right_seats,
       min(seat_number) as first_no, max(seat_number) as last_no
from public.seats
where venue_id = (select id from public.venues where name = 'Shoemaker Auditorium')
group by row_label, row_order
order by row_order;
