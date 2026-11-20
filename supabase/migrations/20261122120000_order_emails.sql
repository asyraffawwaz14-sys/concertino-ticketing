-- Transactional email bookkeeping: each kind of email is sent at most once per order.
-- The server claims a row before sending and releases it if sending fails, so retries are safe
-- and two requests can't both send the same email.

create table public.order_emails (
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('proof_received', 'admin_proof_alert', 'tickets', 'rejected')),
  sent_at timestamptz not null default now(),
  primary key (order_id, kind)
);

alter table public.order_emails enable row level security;

create policy "Staff read email log"
  on public.order_emails for select
  to authenticated
  using (public.is_staff());

-- Owner of the order or staff may claim; returns false if that email was already claimed.
create function public.claim_order_email(p_order_id uuid, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed int;
begin
  if (select auth.uid()) is not null
     and not public.is_staff()
     and not exists (select 1 from public.orders where id = p_order_id and user_id = (select auth.uid())) then
    raise exception 'not_allowed';
  end if;

  insert into public.order_emails (order_id, kind) values (p_order_id, p_kind)
  on conflict do nothing;
  get diagnostics v_claimed = row_count;
  return v_claimed = 1;
end;
$$;

create function public.release_order_email(p_order_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not public.is_staff()
     and not exists (select 1 from public.orders where id = p_order_id and user_id = (select auth.uid())) then
    raise exception 'not_allowed';
  end if;
  delete from public.order_emails where order_id = p_order_id and kind = p_kind;
end;
$$;

revoke execute on function public.claim_order_email(uuid, text) from public, anon;
revoke execute on function public.release_order_email(uuid, text) from public, anon;
grant execute on function public.claim_order_email(uuid, text) to authenticated, service_role;
grant execute on function public.release_order_email(uuid, text) to authenticated, service_role;
