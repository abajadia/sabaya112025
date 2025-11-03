-- Sabaya inventory stock bootstrap
-- Execute in Supabase SQL editor or via psql to recreate the aggregated
-- inventory_stock table populated from validated arrivals and returns.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

drop trigger if exists trg_inventory_arrivals_stock on public.inventory_arrivals;
drop trigger if exists trg_inventory_transfers_stock on public.inventory_transfers;
drop function if exists public.sync_inventory_stock cascade;
drop function if exists public.refresh_inventory_stock cascade;
drop table if exists public.inventory_stock cascade;

create table public.inventory_stock (
  product_id uuid not null references public.products (id) on delete cascade,
  product_name text,
  product_category text,
  sale_price numeric(14,2),
  depot_quantities jsonb not null default '{}'::jsonb,
  depot_alerts jsonb default '{}'::jsonb,
  total_quantity numeric(18,4) default 0,
  unit_cost numeric(18,6) default 0,
  total_cost numeric(20,6) default 0,
  updated_at timestamp with time zone default now(),
  constraint inventory_stock_pk primary key (product_id)
);

comment on table public.inventory_stock is 'Stock courant par produit et par dépôt, dérivé automatiquement des arrivages validés et retours.';

create or replace function public.refresh_inventory_stock()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- TRUNCATE avoids the safeupdate extension blocking delete-all statements.
  truncate table public.inventory_stock;

  with default_depots as (
    -- Keep this list aligned with the depot ids exposed in the desktop app.
    select jsonb_object_agg(depot_id, to_jsonb(0)) as zero_map
    from (values
      ('sabaya'),
      ('charifa'),
      ('consignations'),
      ('shopifyCasa'),
      ('shopifyTetouan')
    ) as depots(depot_id)
  ),
  arrival_events as (
    select
      ia.product_id,
      (kv.key)::text as depot_id,
      (kv.value)::numeric as qty,
      ia.unit_cost,
      coalesce(ia.updated_at, ia.created_at, now()) as event_ts
    from public.inventory_arrivals ia
      cross join jsonb_each_text(ia.depot_quantities) kv
    where ia.product_id is not null
      and (kv.value)::numeric > 0
      and (
        ia.arrival_type = 'return'
        or (ia.arrival_type = 'order' and ia.arrival_stage = 'validated')
      )
  ),
  arrival_cumulative as (
    select
      product_id,
      depot_id,
      sum(qty) as total_qty,
      sum(qty * unit_cost) as total_cost_basis,
      case when sum(qty) > 0 then sum(qty * unit_cost) / sum(qty) else 0 end as weighted_unit_cost,
      max(event_ts) as last_stock_update_at
    from arrival_events
    group by product_id, depot_id
  ),
  transfer_events as (
    select
      it.product_id,
      it.from_depot as depot_id,
      (-1 * it.quantity)::numeric as qty,
      coalesce(it.updated_at, it.created_at, now()) as event_ts
    from public.inventory_transfers it
    where it.product_id is not null
      and it.status = 'completed'
  union all
    select
      it.product_id,
      it.to_depot as depot_id,
      (it.quantity)::numeric as qty,
      coalesce(it.updated_at, it.created_at, now()) as event_ts
    from public.inventory_transfers it
    where it.product_id is not null
      and it.status = 'completed'
  ),
  transfer_cumulative as (
    select
      product_id,
      depot_id,
      sum(qty) as total_qty,
      max(event_ts) as last_transfer_at
    from transfer_events
    group by product_id, depot_id
  ),
  combined as (
    select
      coalesce(ac.product_id, tc.product_id) as product_id,
      coalesce(ac.depot_id, tc.depot_id) as depot_id,
      coalesce(ac.total_qty, 0) + coalesce(tc.total_qty, 0) as total_qty,
      coalesce(ac.total_cost_basis, 0) as total_cost_basis,
      coalesce(ac.weighted_unit_cost, 0) as weighted_unit_cost,
      greatest(
        coalesce(ac.last_stock_update_at, 'epoch'::timestamptz),
        coalesce(tc.last_transfer_at, 'epoch'::timestamptz)
      ) as last_stock_update_at
    from arrival_cumulative ac
    full outer join transfer_cumulative tc
      on tc.product_id = ac.product_id and tc.depot_id = ac.depot_id
  ),
  aggregated as (
    select
      c.product_id,
      jsonb_object_agg(c.depot_id, round(c.total_qty, 4)) as depot_quantities,
      sum(c.total_qty) as total_quantity,
      sum(c.total_cost_basis) as total_cost,
      case when sum(c.total_qty) > 0 then sum(c.total_cost_basis) / sum(c.total_qty) else 0 end as avg_unit_cost,
      max(c.last_stock_update_at) as updated_at
    from combined c
    group by c.product_id
  ),
  all_products as (
    select
      p.id as product_id,
      p.name as product_name,
      p.category as product_category,
      case when p.price is not null then round(p.price::numeric, 2) else null end as sale_price,
      coalesce(p.stock_alerts, '{}'::jsonb) as depot_alerts
    from public.products p
  )
  insert into public.inventory_stock (
    product_id, product_name, product_category, sale_price,
    depot_quantities, depot_alerts, total_quantity, unit_cost, total_cost, updated_at
  )
  select
    ap.product_id,
    ap.product_name,
    ap.product_category,
    ap.sale_price,
    coalesce(dd.zero_map, '{}'::jsonb) || coalesce(agg.depot_quantities, '{}'::jsonb),
    ap.depot_alerts,
    coalesce(round(agg.total_quantity, 4), 0),
    coalesce(round(agg.avg_unit_cost, 6), 0),
    coalesce(round(agg.total_cost, 6), 0),
    coalesce(agg.updated_at, now())
  from all_products ap
  cross join default_depots dd
  left join aggregated agg on agg.product_id = ap.product_id;

  return;
end;
$$;

create or replace function public.sync_inventory_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_inventory_stock();
  return null;
end;
$$;


create trigger trg_inventory_arrivals_stock
  after insert or update or delete on public.inventory_arrivals
  for each statement execute function public.sync_inventory_stock();

create trigger trg_inventory_transfers_stock
  after insert or update or delete on public.inventory_transfers
  for each statement execute function public.sync_inventory_stock();

select public.refresh_inventory_stock();

alter table public.inventory_stock enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_stock'
      and policyname = 'inventory_stock_authenticated_all'
  ) then
    create policy inventory_stock_authenticated_all on public.inventory_stock for all using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
end $$;
