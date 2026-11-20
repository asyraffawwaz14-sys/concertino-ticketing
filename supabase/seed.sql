-- Starter data matching the original seat-map demo. Replace venue, date and layout with real details.
-- Safe to re-run: every insert is keyed on a natural unique column.

with venue as (
  insert into public.venues (name, city)
  select 'Venue to be announced', 'Jakarta'
  where not exists (select 1 from public.venues where name = 'Venue to be announced')
  returning id
), v as (
  select id from venue
  union all
  select id from public.venues where name = 'Venue to be announced'
  limit 1
)
insert into public.seats (venue_id, row_label, seat_number)
select v.id, r.row_label, n
from v
cross join (values ('H'), ('I'), ('J'), ('K')) as r (row_label)
cross join generate_series(25, 32) as n
on conflict do nothing;

insert into public.events (slug, title, subtitle, description, venue_id, status)
select
  'the-prelude',
  'Concertino Jakarta: The Prelude',
  'An intimate evening of chamber music',
  'The opening chapter of Concertino Jakarta. Date and venue will be announced soon.',
  (select id from public.venues where name = 'Venue to be announced'),
  'published'
on conflict (slug) do nothing;

insert into public.ticket_tiers (event_id, name, price, color, sort_order)
select e.id, t.name, t.price, t.color, t.sort_order
from public.events e
cross join (values
  ('Sapphire', 600000, '#168db3', 1),
  ('Gold', 400000, '#c9953d', 2)
) as t (name, price, color, sort_order)
where e.slug = 'the-prelude'
on conflict (event_id, name) do nothing;

-- Rows H–I are Sapphire, J–K are Gold; a few seats start as sold, like the demo.
insert into public.event_seats (event_id, seat_id, tier_id, status)
select
  e.id,
  s.id,
  (select id from public.ticket_tiers
    where event_id = e.id and name = case when s.row_label in ('H', 'I') then 'Sapphire' else 'Gold' end),
  case when s.row_label || '-' || s.seat_number in ('H-26', 'I-28', 'J-27') then 'sold' else 'available' end::public.seat_status
from public.events e
join public.seats s on s.venue_id = e.venue_id
where e.slug = 'the-prelude'
on conflict do nothing;
