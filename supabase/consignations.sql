-- Consignation stock management
-- Run in Supabase SQL editor or via `psql` to (re)create the consignment
-- allocation tables and helper functions used by the POS Consignation flow.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

drop function if exists public.update_consignment_remaining cascade;
drop function if exists public.set_consignment_allocation cascade;
drop table if exists public.consignment_allocations cascade;

create table public.consignment_allocations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  source_depot text not null default 'consignations',
  assigned_quantity numeric(14,4) not null default 0,
  last_inventory_at timestamptz,
  created_by uuid,
  updated_by uuid,
  constraint consignment_allocations_source_check check (source_depot in ('sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan')),
  constraint consignment_allocations_contact_product_key unique (contact_id, product_id)
);

comment on table public.consignment_allocations is 'Stock attribué par produit pour chaque partenaire en consignation.';
comment on column public.consignment_allocations.assigned_quantity is 'Quantité théorique attribuée au partenaire pour ce produit.';
comment on column public.consignment_allocations.last_inventory_at is 'Dernière date de déclaration de stock pour ce partenaire et produit.';

create index consignment_allocations_contact_idx on public.consignment_allocations (contact_id);
create index consignment_allocations_product_idx on public.consignment_allocations (product_id);

create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger consignment_allocations_set_updated_at
  before update on public.consignment_allocations
  for each row execute function public.set_current_timestamp_updated_at();

alter table public.consignment_allocations enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'consignment_allocations'
      and policyname = 'consignment_allocations_authenticated_all'
  ) then
    create policy consignment_allocations_authenticated_all
      on public.consignment_allocations
      for all
      using (auth.uid() is not null)
      with check (auth.uid() is not null);
  end if;
end $$;

create or replace function public.set_consignment_allocation(
  p_contact_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_source_depot text default 'consignations'
)
returns public.consignment_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target numeric := greatest(coalesce(p_quantity, 0), 0);
  v_source text := coalesce(p_source_depot, 'consignations');
  v_now timestamptz := now();
  v_existing public.consignment_allocations%rowtype;
  v_delta numeric;
  v_delta_int integer;
  v_product_name text;
  v_product_category text;
  v_allocation public.consignment_allocations%rowtype;
  v_notes text;
  v_partner_depot text;
begin
  if p_contact_id is null or p_product_id is null then
    raise exception 'CONTACT_ID_AND_PRODUCT_ID_REQUIRED';
  end if;

  if v_source not in ('sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan') then
    raise exception 'SOURCE_DEPOT_NOT_SUPPORTED';
  end if;

  v_partner_depot := format('consignment_partner_%s', p_contact_id);

  -- Coerce to integer quantities for transfer consistency
  if abs(v_target - round(v_target)) > 0.0001 then
    raise exception 'QUANTITY_MUST_BE_INTEGER';
  end if;
  v_target := round(v_target);

  select *
  into v_existing
  from public.consignment_allocations
  where contact_id = p_contact_id
    and product_id = p_product_id
  for update;

  v_delta := v_target - coalesce(v_existing.assigned_quantity, 0);

  select p.name, p.category
    into v_product_name, v_product_category
  from public.products p
  where p.id = p_product_id;

  if v_product_name is null then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  if abs(v_delta) >= 0.0001 then
    if abs(v_delta - round(v_delta)) > 0.0001 then
      raise exception 'DELTA_MUST_BE_INTEGER';
    end if;

    v_delta_int := round(abs(v_delta))::integer;
    if v_delta_int > 0 then
      if v_delta > 0 then
        v_notes := format('Prêt consignation -> %s', p_contact_id);
        insert into public.inventory_transfers (
          status,
          product_id,
          product_name,
          product_category,
          from_depot,
          to_depot,
          quantity,
          notes
        )
        values (
          'completed',
          p_product_id,
          v_product_name,
          v_product_category,
          v_source,
          v_partner_depot,
          v_delta_int,
          v_notes
        );
      else
        v_notes := format('Retour consignation <- %s', p_contact_id);
        insert into public.inventory_transfers (
          status,
          product_id,
          product_name,
          product_category,
          from_depot,
          to_depot,
          quantity,
          notes
        )
        values (
          'completed',
          p_product_id,
          v_product_name,
          v_product_category,
          v_partner_depot,
          'consignations',
          v_delta_int,
          v_notes
        );
      end if;
    end if;
  end if;

  if v_existing.id is null then
    insert into public.consignment_allocations (
      contact_id,
      product_id,
      source_depot,
      assigned_quantity,
      last_inventory_at,
      created_at,
      updated_at,
      created_by,
      updated_by
    )
    values (
      p_contact_id,
      p_product_id,
      v_source,
      v_target,
      null,
      v_now,
      v_now,
      auth.uid(),
      auth.uid()
    )
    returning * into v_allocation;
  else
    update public.consignment_allocations
    set assigned_quantity = v_target,
        source_depot = v_source,
        updated_at = v_now,
        updated_by = auth.uid()
    where id = v_existing.id
    returning * into v_allocation;
  end if;

  return v_allocation;
end;
$$;

revoke all on function public.set_consignment_allocation(uuid, uuid, numeric, text) from public;
grant execute on function public.set_consignment_allocation(uuid, uuid, numeric, text) to authenticated;

create or replace function public.update_consignment_remaining(
  p_contact_id uuid,
  p_product_id uuid,
  p_remaining numeric,
  p_inventory_at timestamptz default null
)
returns public.consignment_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target numeric := greatest(coalesce(p_remaining, 0), 0);
  v_now timestamptz := now();
  v_allocation public.consignment_allocations%rowtype;
  v_exists boolean := true;
begin
  if p_contact_id is null or p_product_id is null then
    raise exception 'CONTACT_ID_AND_PRODUCT_ID_REQUIRED';
  end if;

  if abs(v_target - round(v_target)) > 0.0001 then
    raise exception 'QUANTITY_MUST_BE_INTEGER';
  end if;
  v_target := round(v_target);

  update public.consignment_allocations
  set assigned_quantity = v_target,
      last_inventory_at = coalesce(p_inventory_at, v_now),
      updated_at = v_now,
      updated_by = auth.uid()
  where contact_id = p_contact_id
    and product_id = p_product_id
  returning * into v_allocation;

  if not found then
    v_exists := false;
    insert into public.consignment_allocations (
      contact_id,
      product_id,
      source_depot,
      assigned_quantity,
      last_inventory_at,
      created_at,
      updated_at,
      created_by,
      updated_by
    )
    values (
      p_contact_id,
      p_product_id,
      'consignations',
      v_target,
      coalesce(p_inventory_at, v_now),
      v_now,
      v_now,
      auth.uid(),
      auth.uid()
    )
    returning * into v_allocation;
  end if;

  return v_allocation;
end;
$$;

revoke all on function public.update_consignment_remaining(uuid, uuid, numeric, timestamptz) from public;
grant execute on function public.update_consignment_remaining(uuid, uuid, numeric, timestamptz) to authenticated;
