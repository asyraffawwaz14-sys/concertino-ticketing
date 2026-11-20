-- Phase 1: profiles with roles, venues, events, ticket tiers and seats.
-- Writes to catalogue tables are admin-only; public visitors can read published events.

-- ---------------------------------------------------------------------------
-- Profiles and roles
-- ---------------------------------------------------------------------------

create type public.app_role as enum ('customer', 'admin', 'crew');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  role public.app_role not null default 'customer',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- security definer so policies can check the caller's role without recursing into profiles RLS.
create function public.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.my_role() in ('admin', 'crew'), false)
$$;

create policy "Users read own profile, admins read all"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or public.is_admin());

create policy "Users update own profile, admins update any"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

-- Only admins may change roles; a customer editing their own name cannot promote themselves.
create function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- No auth.uid() means a server context (SQL editor, service role), which may set roles.
  if new.role is distinct from old.role
     and (select auth.uid()) is not null
     and not public.is_admin() then
    raise exception 'Only admins can change roles';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill accounts that registered before this migration.
insert into public.profiles (id, full_name)
select id, nullif(trim(raw_user_meta_data ->> 'full_name'), '')
from auth.users
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------

create type public.event_status as enum ('draft', 'published', 'cancelled');
create type public.seat_status as enum ('available', 'held', 'sold', 'blocked');

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null default 'Jakarta',
  address text,
  created_at timestamptz not null default now()
);

create table public.seats (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  section text not null default 'Main',
  row_label text not null,
  seat_number int not null check (seat_number > 0),
  unique (venue_id, section, row_label, seat_number)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  subtitle text,
  description text,
  venue_id uuid references public.venues (id) on delete set null,
  starts_at timestamptz,
  doors_open_at timestamptz,
  status public.event_status not null default 'draft',
  max_seats_per_order int not null default 6 check (max_seats_per_order between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ticket_tiers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  price int not null check (price >= 0), -- IDR, whole rupiah
  color text not null default '#c9953d',
  sort_order int not null default 0,
  unique (event_id, name)
);

-- Per-event seat inventory. Phase 2 moves status changes into locking functions.
create table public.event_seats (
  event_id uuid not null references public.events (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete cascade,
  tier_id uuid not null references public.ticket_tiers (id) on delete restrict,
  status public.seat_status not null default 'available',
  primary key (event_id, seat_id)
);

create index event_seats_tier_idx on public.event_seats (tier_id);
create index events_status_starts_idx on public.events (status, starts_at);

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger events_touch_updated_at
  before update on public.events
  for each row execute function public.touch_updated_at();

alter table public.venues enable row level security;
alter table public.seats enable row level security;
alter table public.events enable row level security;
alter table public.ticket_tiers enable row level security;
alter table public.event_seats enable row level security;

-- Public reads
create policy "Anyone reads venues" on public.venues for select using (true);
create policy "Anyone reads seats" on public.seats for select using (true);

create policy "Anyone reads published events, staff read all"
  on public.events for select
  using (status <> 'draft' or public.is_staff());

create policy "Anyone reads tiers of visible events"
  on public.ticket_tiers for select
  using (exists (
    select 1 from public.events e
    where e.id = event_id and (e.status <> 'draft' or public.is_staff())
  ));

create policy "Anyone reads seat inventory of visible events"
  on public.event_seats for select
  using (exists (
    select 1 from public.events e
    where e.id = event_id and (e.status <> 'draft' or public.is_staff())
  ));

-- Admin writes
create policy "Admins manage venues" on public.venues for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage seats" on public.seats for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage events" on public.events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage tiers" on public.ticket_tiers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage seat inventory" on public.event_seats for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
