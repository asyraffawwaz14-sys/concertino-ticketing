-- Concertino Jakarta, 19 December 2026 — matinee and evening at Shoemaker Auditorium, Cikini.
-- Layout (210 seats), stage at the front:
--   VVIP  : one row of 14 invitation-only seats in front, no aisle
--   A–J   : left block 11 seats (1–11), right block 9 seats (12–20)
--   Row J : right block has 5 seats (12–16); the FOH desk takes the last 4 places
--   => 14 VVIP + (10 × 20 − 4) = 14 + 196 = 210
-- Categories (2 rows each, front to back):
--   VVIP Invitation (VVIP, 14) · VIP – Diamond (A–B, 40) · CAT 1 – Ruby (C–D, 40)
--   CAT 2 – Jamrud (E–F, 40) · CAT 3 – Sapphire (G–H, 40) · CAT 4 – Gold (I–J, 36)
-- Both shows start as drafts with time TBA and prices unset (0): create_order refuses zero-total
-- orders without a code, so nothing can be sold until prices are filled in and published.
-- Safe to re-run.

insert into public.venues (name, city, address, layout)
select
  'Shoemaker Auditorium', 'Jakarta', 'Cikini, Jakarta Pusat',
  '{"markers": [{"row": "J", "section": "Right", "label": "FOH", "seats": 4}]}'::jsonb
where not exists (select 1 from public.venues where name = 'Shoemaker Auditorium');

-- FOH is part of the seating area: it occupies the last 4 places of row J on the right.
update public.venues
set layout = '{"markers": [{"row": "J", "section": "Right", "label": "FOH", "seats": 4}]}'::jsonb
where name = 'Shoemaker Auditorium';

with v as (select id from public.venues where name = 'Shoemaker Auditorium')
insert into public.seats (venue_id, section, row_label, row_order, seat_number)
select v.id, 'VVIP', 'VVIP', 0, n from v, generate_series(1, 14) as n
union all
select v.id,
       case when n <= 11 then 'Left' else 'Right' end,
       r.row_label, r.row_order, n
from v
cross join (values ('A',1),('B',2),('C',3),('D',4),('E',5),('F',6),('G',7),('H',8),('I',9),('J',10)) as r (row_label, row_order)
cross join generate_series(1, 20) as n
where not (r.row_label = 'J' and n > 16)
on conflict do nothing;

insert into public.events (slug, title, subtitle, description, venue_id, starts_at, doors_open_at, time_tba, status)
select x.slug, x.title, x.subtitle,
       'Theme to be announced. An intimate chamber music experience at Shoemaker Auditorium, Cikini.',
       (select id from public.venues where name = 'Shoemaker Auditorium'),
       x.starts_at, x.starts_at - interval '30 minutes', true, 'draft'
from (values
  ('december-2026-matinee', 'Concertino Jakarta: December Concert', 'Matinee performance', timestamptz '2026-12-19 14:00+07'),
  ('december-2026-evening', 'Concertino Jakarta: December Concert', 'Evening performance', timestamptz '2026-12-19 19:30+07')
) as x (slug, title, subtitle, starts_at)
on conflict (slug) do nothing;

insert into public.ticket_tiers (event_id, name, price, color, sort_order, invitation_only)
select e.id, t.name, 0, t.color, t.sort_order, t.invitation_only
from public.events e
cross join (values
  ('VVIP Invitation',  '#8a5cc7', 0, true),
  ('VIP – Diamond',    '#2a9bb5', 1, false),
  ('CAT 1 – Ruby',     '#b8264a', 2, false),
  ('CAT 2 – Jamrud',   '#1f8a5b', 3, false),
  ('CAT 3 – Sapphire', '#2554a8', 4, false),
  ('CAT 4 – Gold',     '#c9953d', 5, false)
) as t (name, color, sort_order, invitation_only)
where e.slug in ('december-2026-matinee', 'december-2026-evening')
on conflict (event_id, name) do nothing;

-- Assign each seat its category by row. Re-running re-applies the mapping to seats not yet sold.
insert into public.event_seats (event_id, seat_id, tier_id)
select e.id, s.id,
       (select id from public.ticket_tiers
         where event_id = e.id
           and name = case
             when s.row_label = 'VVIP' then 'VVIP Invitation'
             when s.row_label in ('A', 'B') then 'VIP – Diamond'
             when s.row_label in ('C', 'D') then 'CAT 1 – Ruby'
             when s.row_label in ('E', 'F') then 'CAT 2 – Jamrud'
             when s.row_label in ('G', 'H') then 'CAT 3 – Sapphire'
             else 'CAT 4 – Gold'
           end)
from public.events e
join public.seats s on s.venue_id = e.venue_id
where e.slug in ('december-2026-matinee', 'december-2026-evening')
on conflict (event_id, seat_id) do update
  set tier_id = excluded.tier_id
  where public.event_seats.status = 'available' and public.event_seats.order_id is null;

-- Drop the earlier single "Regular" tier once no seat uses it.
delete from public.ticket_tiers t
using public.events e
where t.event_id = e.id
  and e.slug in ('december-2026-matinee', 'december-2026-evening')
  and t.name = 'Regular'
  and not exists (select 1 from public.event_seats es where es.tier_id = t.id);

-- The Prelude was a placeholder: hide it, keeping its test order and tickets for the record.
update public.events set status = 'draft' where slug = 'the-prelude';
