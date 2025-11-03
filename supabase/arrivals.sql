-- Sabaya inventory arrivals bootstrap
-- Execute in Supabase SQL editor or via psql to (re)create the arrivals table
-- used by the desktop Inventory Arrivals workflow.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Drop and recreate for local development resets.
drop table if exists public.inventory_arrivals cascade;

create table public.inventory_arrivals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),

  arrival_type text not null check (arrival_type in ('order', 'return')),
  arrival_stage text not null check (
    arrival_stage in (
      'draft', 'ordered', 'deposit', 'paid', 'validated',
      'initiated', 'received', 'restocked'
    )
  ),

  product_id uuid references public.products (id) on delete set null,
  supplier_id uuid references public.contacts (id) on delete set null,

  order_reference text,
  depot_quantities jsonb not null default '{}'::jsonb,

  total_quantity integer not null default 0,
  unit_cost numeric(14,2) not null default 0,
  total_cost numeric(16,2) not null default 0,

  cost_supplier_price numeric(14,2) not null default 0,
  cost_insurance numeric(14,2) not null default 0,
  cost_import_vat numeric(14,2) not null default 0,
  cost_lab_fees numeric(14,2) not null default 0,
  cost_internal_transport numeric(14,2) not null default 0,
  cost_documentation numeric(14,2) not null default 0,
  cost_bank_fees numeric(14,2) not null default 0,
  cost_customs_duties numeric(14,2) not null default 0,
  cost_forwarding_fees numeric(14,2) not null default 0,
  cost_maritime_transport numeric(14,2) not null default 0,
  cost_packaging numeric(14,2) not null default 0,
  cost_units integer not null default 0,

  expected_date date,
  refund_amount numeric(14,2),
  origin text,
  reason text,
  supplier_name text,
  product_name text,

  constraint inventory_arrivals_total_qty check (total_quantity >= 0),
  constraint inventory_arrivals_unit_cost check (unit_cost >= 0),
  constraint inventory_arrivals_total_cost check (total_cost >= 0),
  constraint inventory_arrivals_refund_amount check (refund_amount is null or refund_amount >= 0),
  constraint inventory_arrivals_costs_non_negative check (
    cost_supplier_price >= 0 and
    cost_insurance >= 0 and
    cost_import_vat >= 0 and
    cost_lab_fees >= 0 and
    cost_internal_transport >= 0 and
    cost_documentation >= 0 and
    cost_bank_fees >= 0 and
    cost_customs_duties >= 0 and
    cost_forwarding_fees >= 0 and
    cost_maritime_transport >= 0 and
    cost_packaging >= 0 and
    cost_units >= 0
  )
);

comment on table public.inventory_arrivals is 'Historique des arrivages (commandes et retours) pour la gestion du stock Sabaya.';
comment on column public.inventory_arrivals.depot_quantities is 'Répartition des quantités par dépôt (JSON: {"depotId": qty}).';
comment on column public.inventory_arrivals.cost_supplier_price is 'Montant facturé par le fournisseur pour l''arrivage.';
comment on column public.inventory_arrivals.cost_units is 'Nombre d''unités pris en compte dans le calcul détaillé des coûts.';

create index inventory_arrivals_created_at_idx on public.inventory_arrivals (created_at desc);
create index inventory_arrivals_type_idx on public.inventory_arrivals (arrival_type);
create index inventory_arrivals_stage_idx on public.inventory_arrivals (arrival_stage);
create index inventory_arrivals_product_idx on public.inventory_arrivals (product_id);
create index inventory_arrivals_supplier_idx on public.inventory_arrivals (supplier_id);

create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger inventory_arrivals_updated_at
  before update on public.inventory_arrivals
  for each row execute function public.set_current_timestamp_updated_at();

alter table public.inventory_arrivals enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inventory_arrivals' and policyname = 'auth_read_inventory_arrivals'
  ) then
    create policy auth_read_inventory_arrivals on public.inventory_arrivals for select using (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inventory_arrivals' and policyname = 'auth_insert_inventory_arrivals'
  ) then
    create policy auth_insert_inventory_arrivals on public.inventory_arrivals for insert with check (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inventory_arrivals' and policyname = 'auth_update_inventory_arrivals'
  ) then
    create policy auth_update_inventory_arrivals on public.inventory_arrivals for update using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'inventory_arrivals' and policyname = 'auth_delete_inventory_arrivals'
  ) then
    create policy auth_delete_inventory_arrivals on public.inventory_arrivals for delete using (auth.uid() is not null);
  end if;
end $$;
