-- 2 December 2026: evening show offers (applied in the SQL editor).
-- VVIP goes on sale (no longer invitation only), early bird 20%, group offer 20% for 8+ tickets,
-- and up to 10 seats per order so a group fits in one transaction.
update public.ticket_tiers t set name = 'VVIP', invitation_only = false
from public.events e where e.id = t.event_id and e.slug = 'december-2026-evening' and t.name = 'VVIP Invitation';
update public.events
set early_bird_percent = 20, group_min_tickets = 8, group_percent = 20, max_seats_per_order = greatest(max_seats_per_order, 10)
where slug = 'december-2026-evening';
