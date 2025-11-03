-- Create team_members table to back the Settings invitation flow
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  auth_user_id uuid unique,
  email text not null unique,
  full_name text,
  role_code text not null references public.admin_roles (code) on update cascade,
  status text not null default 'invited' check (status in ('invited','active','suspended')),
  invited_at timestamp with time zone default now(),
  last_sign_in_at timestamp with time zone
);

create index if not exists team_members_email_idx on public.team_members ((lower(email)));
create index if not exists team_members_role_code_idx on public.team_members (role_code);

-- Ensure updated_at is refreshed whenever we write to the table
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists team_members_update_timestamp on public.team_members;
create trigger team_members_update_timestamp
before update on public.team_members
for each row execute function public.set_updated_at();

alter table public.team_members enable row level security;

drop policy if exists team_members_authenticated_select on public.team_members;
drop policy if exists team_members_authenticated_insert on public.team_members;
drop policy if exists team_members_authenticated_update on public.team_members;
drop policy if exists team_members_authenticated_delete on public.team_members;

create policy team_members_authenticated_select
  on public.team_members for select
  using (auth.uid() is not null);

create policy team_members_authenticated_insert
  on public.team_members for insert
  with check (auth.uid() is not null);

create policy team_members_authenticated_update
  on public.team_members for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create policy team_members_authenticated_delete
  on public.team_members for delete
  using (auth.uid() is not null);

-- tighten admin_roles policies if they were previously wide open
alter table public.admin_roles enable row level security;

drop policy if exists admin_roles_select_all on public.admin_roles;
drop policy if exists admin_roles_insert_all on public.admin_roles;
drop policy if exists admin_roles_update_all on public.admin_roles;
drop policy if exists admin_roles_delete_all on public.admin_roles;
drop policy if exists admin_roles_authenticated_select on public.admin_roles;
drop policy if exists admin_roles_authenticated_insert on public.admin_roles;
drop policy if exists admin_roles_authenticated_update on public.admin_roles;
drop policy if exists admin_roles_authenticated_delete on public.admin_roles;

create policy admin_roles_authenticated_select
  on public.admin_roles for select
  using (auth.uid() is not null);

create policy admin_roles_authenticated_insert
  on public.admin_roles for insert
  with check (auth.uid() is not null);

create policy admin_roles_authenticated_update
  on public.admin_roles for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create policy admin_roles_authenticated_delete
  on public.admin_roles for delete
  using (auth.uid() is not null);
