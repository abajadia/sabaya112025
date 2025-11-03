-- Sabaya inventory transfers bootstrap
-- Execute in Supabase SQL editor or via psql to (re)create the transfers table
-- used by the Inventory > Transferts workflow.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Reset table for local development runs.
drop table if exists public.inventory_transfers cascade;

create table public.inventory_transfers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),

  status text not null check (status in ('pending', 'inTransit', 'completed', 'cancelled')),
  product_id uuid not null references public.products (id) on delete cascade,
  product_name text,
  product_category text,
  from_depot text not null,
  to_depot text not null,
  quantity integer not null,
  notes text,

  constraint inventory_transfers_quantity_positive check (quantity > 0),
  constraint inventory_transfers_distinct_depots check (from_depot <> to_depot)
);

comment on table public.inventory_transfers is 'Historique des transferts entre dépôts pour la gestion du stock Sabaya.';
comment on column public.inventory_transfers.from_depot is 'Identifiant du dépôt source (par exemple sabaya, charifa, consignations).';
comment on column public.inventory_transfers.to_depot is 'Identifiant du dépôt de destination.';

create index inventory_transfers_created_at_idx on public.inventory_transfers (created_at desc);
create index inventory_transfers_status_idx on public.inventory_transfers (status);
create index inventory_transfers_from_idx on public.inventory_transfers (from_depot);
create index inventory_transfers_to_idx on public.inventory_transfers (to_depot);

create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger inventory_transfers_updated_at
  before update on public.inventory_transfers
  for each row execute function public.set_current_timestamp_updated_at();

alter table public.inventory_transfers enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_transfers'
      and policyname = 'auth_read_inventory_transfers'
  ) then
    create policy auth_read_inventory_transfers
      on public.inventory_transfers
      for select
      using (auth.uid() is not null);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_transfers'
      and policyname = 'auth_insert_inventory_transfers'
  ) then
    create policy auth_insert_inventory_transfers
      on public.inventory_transfers
      for insert
      with check (auth.uid() is not null);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_transfers'
      and policyname = 'auth_update_inventory_transfers'
  ) then
    create policy auth_update_inventory_transfers
      on public.inventory_transfers
      for update
      using (auth.uid() is not null)
      with check (auth.uid() is not null);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_transfers'
      and policyname = 'auth_delete_inventory_transfers'
  ) then
    create policy auth_delete_inventory_transfers
      on public.inventory_transfers
      for delete
      using (auth.uid() is not null);
  end if;
end $$;
