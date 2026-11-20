-- Team management: admins give crew or admin access by email and see who has it.
-- Emails live in auth.users, so listing and lookups go through security definer functions.
-- The last admin can't be demoted, so the portal can never be locked out.

create table public.role_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  old_role public.app_role,
  new_role public.app_role not null,
  changed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.role_changes enable row level security;

create policy "Admins read role changes"
  on public.role_changes for select
  to authenticated
  using (public.is_admin());

create function public.admin_list_team()
returns table (user_id uuid, email text, full_name text, role public.app_role, since timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text, p.full_name, p.role,
         (select max(rc.created_at) from public.role_changes rc where rc.user_id = p.id)
  from public.profiles p
  join auth.users u on u.id = p.id
  where public.is_admin() and p.role in ('admin', 'crew')
  order by p.role, u.email
$$;

create function public.admin_set_role(p_email text, p_role public.app_role)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_old public.app_role;
  v_name text;
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;

  select u.id, p.role, p.full_name into v_user, v_old, v_name
  from auth.users u
  join public.profiles p on p.id = u.id
  where lower(u.email) = lower(trim(p_email));

  if v_user is null then
    raise exception 'user_not_found';
  end if;

  if v_old = 'admin' and p_role <> 'admin'
     and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'last_admin';
  end if;

  if v_old is distinct from p_role then
    update public.profiles set role = p_role where id = v_user;
    insert into public.role_changes (user_id, old_role, new_role, changed_by)
    values (v_user, v_old, p_role, (select auth.uid()));
  end if;

  return json_build_object('user_id', v_user, 'email', lower(trim(p_email)), 'full_name', v_name, 'old_role', v_old, 'role', p_role);
end;
$$;

revoke execute on function public.admin_list_team() from public, anon;
revoke execute on function public.admin_set_role(text, public.app_role) from public, anon;
grant execute on function public.admin_list_team() to authenticated;
grant execute on function public.admin_set_role(text, public.app_role) to authenticated;
