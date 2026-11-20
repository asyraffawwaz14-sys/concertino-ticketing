-- Starter data for The Prelude. Replace venue and date with real details.
-- Layout: rows A–J, 32 seats per row in 4 blocks of 8 (aisles between blocks) = 320 seats.
-- Rows A–E are Sapphire, F–J are Gold.
-- Safe to re-run: every insert is keyed on a natural unique column.

insert into public.venues (name, city)
select 'Venue to be announced', 'Jakarta'
where not exists (select 1 from public.venues where name = 'Venue to be announced');

insert into public.seats (venue_id, section, row_label, seat_number)
select v.id, 'Block ' || ((n - 1) / 8 + 1), r.row_label, n
from public.venues v
cross join unnest(array['A','B','C','D','E','F','G','H','I','J']) as r (row_label)
cross join generate_series(1, 32) as n
where v.name = 'Venue to be announced'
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

insert into public.event_seats (event_id, seat_id, tier_id)
select
  e.id,
  s.id,
  (select id from public.ticket_tiers
    where event_id = e.id and name = case when s.row_label <= 'E' then 'Sapphire' else 'Gold' end)
from public.events e
join public.seats s on s.venue_id = e.venue_id
where e.slug = 'the-prelude'
on conflict do nothing;
