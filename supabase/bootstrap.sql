-- Sabaya catalogue bootstrap
-- Run in Supabase SQL editor or via `npm run supabase:init` to recreate the
-- products & admin tables with authenticated RLS policies.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

drop table if exists public.products cascade;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  name text not null,
  shopify_name text,
  barcode text,
  category text,
  supplier text,
  -- prix de vente TTC
  price numeric,
  image text,
  -- seuils d'alerte par dépôt
  stock_alerts jsonb
);

create index products_created_at_idx on public.products (created_at desc);
-- sku supprimé; aucun index nécessaire
create index products_stock_alerts_gin_idx on public.products using gin (stock_alerts);

alter table public.products enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and policyname = 'auth_read_products') then
    create policy auth_read_products on public.products for select using (auth.uid() is not null);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and policyname = 'auth_insert_products') then
    create policy auth_insert_products on public.products for insert with check (auth.uid() is not null);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and policyname = 'auth_update_products') then
    create policy auth_update_products on public.products for update using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and policyname = 'auth_delete_products') then
    create policy auth_delete_products on public.products for delete using (auth.uid() is not null);
  end if;
end $$;

-- Admin roles & permissions
drop table if exists public.admin_roles cascade;

create table public.admin_roles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  code text not null unique,
  name text not null,
  description text not null,
  badge_label text,
  badge_tone text check (badge_tone in ('emerald', 'blue', 'amber')),
  permissions jsonb not null
);

create index admin_roles_code_idx on public.admin_roles (code);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger admin_roles_update_timestamp
before update on public.admin_roles
for each row
execute function public.set_updated_at();

alter table public.admin_roles enable row level security;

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


insert into public.admin_roles (code, name, description, badge_label, badge_tone, permissions) values
  ('admin', 'Admin', 'Accès absolu à toutes les fenêtres, données financières et modules sensibles.', 'Complet', 'emerald', '{
    "posCharifa": true,
    "posOtherLocations": true,
    "copilot": true,
    "homeDashboard": true,
    "catalog": true,
    "purchases": true,
    "reports": true,
    "finance": true,
    "inventoryOperations": true,
    "inventoryCosts": true,
    "inventoryKpiCards": true
  }'::jsonb),
  ('global_manager', 'Global Manager', 'Pilote les opérations sans exposer les informations financières sensibles.', 'Focus opérations', 'blue', '{
    "posCharifa": true,
    "posOtherLocations": true,
    "copilot": true,
    "homeDashboard": false,
    "catalog": false,
    "purchases": true,
    "reports": false,
    "finance": false,
    "inventoryOperations": true,
    "inventoryCosts": false,
    "inventoryKpiCards": false
  }'::jsonb),
  ('beauty_manager', 'Beauty Center Manager', 'Gère uniquement la boutique Charifa Beauty depuis le POS, sans Copilot.', 'Charifa Beauty', 'amber', '{
    "posCharifa": true,
    "posOtherLocations": false,
    "copilot": false,
    "homeDashboard": false,
    "catalog": false,
    "purchases": false,
    "reports": false,
    "finance": false,
    "inventoryOperations": false,
    "inventoryCosts": false,
    "inventoryKpiCards": false
  }'::jsonb)
on conflict (code)
do update set
  name = excluded.name,
  description = excluded.description,
  badge_label = excluded.badge_label,
  badge_tone = excluded.badge_tone,
  permissions = excluded.permissions;

-- Team members (accounts invited via Supabase Auth)
drop table if exists public.team_members cascade;

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  auth_user_id uuid unique,
  email text not null unique,
  full_name text,
  role_code text not null references public.admin_roles (code) on update cascade,
  status text not null default 'invited' check (status in ('invited', 'active', 'suspended')),
  invited_at timestamp with time zone default now(),
  last_sign_in_at timestamp with time zone
);

create index team_members_email_idx on public.team_members ((lower(email)));
create index team_members_role_code_idx on public.team_members (role_code);

create trigger team_members_update_timestamp
before update on public.team_members
for each row
execute function public.set_updated_at();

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

-- Seed team_members from existing auth users to keep UI in sync when bootstrap is re-run
insert into public.team_members (auth_user_id, email, full_name, role_code, status, invited_at, last_sign_in_at)
select
  u.id,
  u.email,
  nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
  coalesce(nullif(trim(u.raw_user_meta_data->>'role_code'), ''), 'admin'),
  case
    when u.banned_until is not null then 'suspended'
    when u.last_sign_in_at is not null or u.email_confirmed_at is not null then 'active'
    else 'invited'
  end,
  coalesce(u.invited_at, u.created_at),
  u.last_sign_in_at
from auth.users as u
where not exists (
  select 1
  from public.team_members tm
  where lower(tm.email) = lower(u.email)
);

-- Delete helper for team members and linked Auth users
drop function if exists public.delete_team_member(text);

create function public.delete_team_member(p_email text)
returns table (
  deleted_email text,
  auth_deleted boolean,
  notes text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  trimmed_email text := lower(trim(p_email));
  auth_row auth.users%rowtype;
  deleted_count integer := 0;
begin
  if trimmed_email is null or trimmed_email = '' then
    raise exception 'delete_team_member: email requis';
  end if;

  select *
  into auth_row
  from auth.users
  where lower(email) = trimmed_email
  limit 1;

  if auth_row.id is not null then
    perform auth.delete_user(auth_row.id);
  end if;

  delete from public.team_members
  where lower(email) = trimmed_email;

  get diagnostics deleted_count = row_count;

  return query
  select
    trimmed_email,
    auth_row.id is not null as auth_deleted,
    case
      when auth_row.id is not null and deleted_count > 0 then 'Compte Auth et team_members supprimés.'
      when auth_row.id is not null and deleted_count = 0 then 'Compte Auth supprimé. Aucun enregistrement team_members trouvé.'
      when auth_row.id is null and deleted_count > 0 then 'Ligne team_members supprimée. Aucun compte Auth associé.'
      else 'Aucun compte Auth ni ligne team_members trouvés pour cette adresse.'
    end;
end;
$$;

comment on function public.delete_team_member(text)
  is 'Supprime un compte Sabaya (Auth + team_members) en se basant sur son e-mail.';

grant execute on function public.delete_team_member(text) to authenticated, service_role, anon;
