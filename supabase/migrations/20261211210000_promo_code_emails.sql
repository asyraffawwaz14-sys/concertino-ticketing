-- Log of invitation emails an admin sent for a promo or invitation code, so the admin page can show
-- who already received which code.

create table public.promo_code_emails (
  id bigint generated always as identity primary key,
  promo_code_id uuid not null references public.promo_codes (id) on delete cascade,
  sent_to text not null check (length(sent_to) between 3 and 254),
  sent_by uuid default auth.uid() references auth.users (id) on delete set null,
  sent_at timestamptz not null default now()
);

create index promo_code_emails_code_idx on public.promo_code_emails (promo_code_id, sent_at desc);

alter table public.promo_code_emails enable row level security;
revoke all on public.promo_code_emails from anon, authenticated;
grant select, insert on public.promo_code_emails to authenticated;

create policy "Admins read invitation emails"
  on public.promo_code_emails for select to authenticated
  using (public.is_admin());

create policy "Admins log invitation emails"
  on public.promo_code_emails for insert to authenticated
  with check (public.is_admin());
