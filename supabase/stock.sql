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
  depot_costs jsonb default '{}'::jsonb,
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
  truncate table public.inventory_stock;

  with default_depots as (
    select jsonb_object_agg(depot_id, to_jsonb(0)) as zero_map
    from (values
      ('sabaya'),
      ('charifa'),
      ('consignations'),
      ('shopifyCasa'),
      ('shopifyTetouan')
    ) as depots(depot_id)
  ),
  movement_totals as (
    select
      sm.product_id,
      sm.depot_id,
      sum(sm.quantity) as total_qty,
      max(sm.occurred_at) as last_movement_at
    from public.stock_movements sm
    group by sm.product_id, sm.depot_id
  ),
  aggregated as (
    select
      mt.product_id,
      jsonb_object_agg(mt.depot_id, round(coalesce(mt.total_qty, 0), 4)) as depot_quantities,
      sum(mt.total_qty) as total_quantity,
      max(mt.last_movement_at) as updated_at
    from movement_totals mt
    group by mt.product_id
  ),
  all_products as (
    select
      p.id as product_id,
      p.name as product_name,
      p.category as product_category,
      case when p.price_ttc is not null then round(p.price_ttc::numeric, 2) else null end as sale_price,
      coalesce(p.stock_alerts, '{}'::jsonb) as depot_alerts
    from public.products p
  )
  insert into public.inventory_stock (
    product_id, product_name, product_category, sale_price,
    depot_quantities, depot_alerts, depot_costs, total_quantity, unit_cost, total_cost, updated_at
  )
  select
    ap.product_id,
    ap.product_name,
    ap.product_category,
    ap.sale_price,
    coalesce(dd.zero_map, '{}'::jsonb) || coalesce(agg.depot_quantities, '{}'::jsonb),
    ap.depot_alerts,
    '{}'::jsonb,
    coalesce(round(agg.total_quantity, 4), 0),
    0,
    0,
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

-- ============================================================================
-- STOCK MOVEMENT LOGGING
-- ============================================================================

create or replace function public.log_inventory_arrivals_movements()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kv record;
  quantity numeric;
  depot_id text;
  movement_kind text;
begin
  if new.product_id is null or new.depot_quantities is null then
    return new;
  end if;

  movement_kind := case when new.arrival_type = 'return' then 'return' else 'arrival' end;

  for kv in select key, value from jsonb_each_text(new.depot_quantities)
  loop
    quantity := nullif(kv.value, '')::numeric;
    if quantity is null or quantity = 0 then
      continue;
    end if;
    depot_id := kv.key::text;
    perform public.log_stock_movement(
      new.product_id,
      depot_id,
      quantity,
      movement_kind,
      new.id,
      'inventory_arrivals',
      jsonb_build_object('arrival_stage', new.arrival_stage),
      new.created_at
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists trg_inventory_arrivals_movements on public.inventory_arrivals;
create trigger trg_inventory_arrivals_movements
  after insert on public.inventory_arrivals
  for each row execute function public.log_inventory_arrivals_movements();

create or replace function public.log_inventory_transfers_movements()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.product_id is null or new.status <> 'completed' then
    return new;
  end if;

  if coalesce(new.quantity, 0) = 0 then
    return new;
  end if;

  if new.from_depot is not null then
    perform public.log_stock_movement(
      new.product_id,
      new.from_depot,
      -new.quantity,
      'transfer_out',
      new.id,
      'inventory_transfers',
      jsonb_build_object('to_depot', new.to_depot),
      new.created_at
    );
  end if;

  if new.to_depot is not null then
    perform public.log_stock_movement(
      new.product_id,
      new.to_depot,
      new.quantity,
      'transfer_in',
      new.id,
      'inventory_transfers',
      jsonb_build_object('from_depot', new.from_depot),
      new.created_at
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_inventory_transfers_movements on public.inventory_transfers;
create trigger trg_inventory_transfers_movements
  after insert or update on public.inventory_transfers
  for each row execute function public.log_inventory_transfers_movements();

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

create or replace function public.rebuild_stock_movements()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  arrival record;
  kv record;
  transfer record;
  sale record;
  line_item record;
  pack_items jsonb;
  component record;
  component_uuid uuid;
  component_qty numeric;
  resolved_depot text;
begin
  truncate table public.stock_movements;

  for arrival in select * from public.inventory_arrivals loop
    if arrival.product_id is null or arrival.depot_quantities is null then
      continue;
    end if;
    for kv in select key, value from jsonb_each_text(arrival.depot_quantities) loop
      component_qty := nullif(kv.value, '')::numeric;
      if component_qty is null or component_qty = 0 then
        continue;
      end if;
      perform public.log_stock_movement(
        arrival.product_id,
        kv.key::text,
        component_qty,
        case when arrival.arrival_type = 'return' then 'return' else 'arrival' end,
        arrival.id,
        'inventory_arrivals',
        jsonb_build_object('arrival_stage', arrival.arrival_stage),
        coalesce(arrival.created_at, arrival.updated_at, now())
      );
    end loop;
  end loop;

  for transfer in select * from public.inventory_transfers where product_id is not null and status = 'completed' loop
    if coalesce(transfer.quantity, 0) = 0 then
      continue;
    end if;
    if transfer.from_depot is not null then
      perform public.log_stock_movement(
        transfer.product_id,
        transfer.from_depot,
        -transfer.quantity,
        'transfer_out',
        transfer.id,
        'inventory_transfers',
        jsonb_build_object('to_depot', transfer.to_depot),
        coalesce(transfer.updated_at, transfer.created_at, now())
      );
    end if;
    if transfer.to_depot is not null then
      perform public.log_stock_movement(
        transfer.product_id,
        transfer.to_depot,
        transfer.quantity,
        'transfer_in',
        transfer.id,
        'inventory_transfers',
        jsonb_build_object('from_depot', transfer.from_depot),
        coalesce(transfer.updated_at, transfer.created_at, now())
      );
    end if;
  end loop;

  for sale in
    select s.id, s.line_items, public.resolve_sale_stock_depot(s.id) as resolved_depot
    from public.sales s
  loop
    resolved_depot := sale.resolved_depot;
    if resolved_depot is null then
      continue;
    end if;

    for line_item in
      select *
      from jsonb_to_recordset(coalesce(sale.line_items, '[]'::jsonb)) as li(
        id uuid,
        product_id uuid,
        pack_id uuid,
        product_name text,
        quantity numeric,
        unit_price numeric,
        total_price numeric
      )
    loop
      if coalesce(line_item.quantity, 0) = 0 then
        continue;
      end if;

      if line_item.product_id is not null then
        perform public.log_stock_movement(
          line_item.product_id,
          resolved_depot,
          -line_item.quantity,
          'sale',
          sale.id,
          'sales',
          jsonb_build_object('sale_line_id', line_item.id, 'product_name', line_item.product_name)
        );
        continue;
      end if;

      if line_item.pack_id is null then
        continue;
      end if;

      select items into pack_items from public.packs where id = line_item.pack_id;
      if pack_items is null then
        continue;
      end if;

      for component in select jsonb_array_elements(pack_items) as item loop
        begin
          component_uuid :=
            coalesce(component.item ->> 'productId', component.item ->> 'product_id', component.item ->> 'id', component.item ->> 'product')::uuid;
        exception when others then
          component_uuid := null;
        end;
        if component_uuid is null then
          continue;
        end if;
        component_qty := coalesce(nullif(component.item ->> 'quantity', '')::numeric, 1);
        if component_qty <= 0 then
          component_qty := 1;
        end if;
        perform public.log_stock_movement(
          component_uuid,
          resolved_depot,
          -line_item.quantity * component_qty,
          'sale',
          sale.id,
          'sales',
          jsonb_build_object('sale_line_id', line_item.id, 'pack_id', line_item.pack_id)
        );
      end loop;
    end loop;
  end loop;

  perform public.refresh_inventory_stock();
end;
$$;

-- ============================================================================
-- INCREMENTAL STOCK RECONCILIATION
-- ============================================================================

create or replace function public.recalculate_inventory_stock_products(p_product_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_id uuid;
  v_product record;
  v_depot_defaults jsonb;
  v_quantities jsonb;
  v_total_quantity numeric;
  v_last_movement timestamptz;
begin
  if p_product_ids is null or array_length(p_product_ids, 1) is null then
    return;
  end if;

  select jsonb_object_agg(depot_id, to_jsonb(0))
  into v_depot_defaults
  from (values
    ('sabaya'),
    ('charifa'),
    ('consignations'),
    ('shopifyCasa'),
    ('shopifyTetouan')
  ) as depots(depot_id);

  v_depot_defaults := coalesce(v_depot_defaults, '{}'::jsonb);

  foreach v_product_id in array p_product_ids loop
    exit when v_product_id is null;

    select
      p.id as product_id,
      p.name,
      p.category,
      case when p.price_ttc is not null then round(p.price_ttc::numeric, 2) else null end as sale_price,
      coalesce(p.stock_alerts, '{}'::jsonb) as depot_alerts
    into v_product
    from public.products p
    where p.id = v_product_id
    limit 1;

    if not found then
      continue;
    end if;

    with movement_totals as (
      select depot_id, sum(quantity) as total_qty
      from public.stock_movements
      where product_id = v_product_id
      group by depot_id
    )
    select
      jsonb_object_agg(mt.depot_id, round(coalesce(mt.total_qty, 0), 4)),
      sum(mt.total_qty)
    into v_quantities, v_total_quantity
    from movement_totals mt;

    select max(occurred_at) into v_last_movement
    from public.stock_movements
    where product_id = v_product_id;

    v_quantities := coalesce(v_depot_defaults, '{}'::jsonb) || coalesce(v_quantities, '{}'::jsonb);
    v_total_quantity := coalesce(round(v_total_quantity, 4), 0);

    insert into public.inventory_stock (
      product_id,
      product_name,
      product_category,
      sale_price,
      depot_quantities,
      depot_alerts,
      depot_costs,
      total_quantity,
      unit_cost,
      total_cost,
      updated_at
    )
    values (
      v_product.product_id,
      v_product.name,
      v_product.category,
      v_product.sale_price,
      v_quantities,
      v_product.depot_alerts,
      '{}'::jsonb,
      v_total_quantity,
      0,
      0,
      coalesce(v_last_movement, now())
    )
    on conflict (product_id) do update
      set depot_quantities = excluded.depot_quantities,
          total_quantity = excluded.total_quantity,
          updated_at = excluded.updated_at,
          product_name = excluded.product_name,
          product_category = excluded.product_category,
          sale_price = excluded.sale_price,
          depot_alerts = excluded.depot_alerts;
  end loop;
end;
$$;

create or replace function public.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.product_id is null then
    return new;
  end if;

  perform public.recalculate_inventory_stock_products(array[new.product_id]);
  return new;
end;
$$;

drop trigger if exists trg_stock_movements_apply on public.stock_movements;
create trigger trg_stock_movements_apply
  after insert on public.stock_movements
  for each row execute function public.apply_stock_movement();

-- ============================================================================
-- PRODUCTS ↔ INVENTORY STOCK SYNC
-- ============================================================================

create or replace function public.sync_product_inventory_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if new.id is null then
    return new;
  end if;

  perform public.recalculate_inventory_stock_products(array[new.id]);
  return new;
end;
$$;

drop trigger if exists trg_products_inventory_stock on public.products;
create trigger trg_products_inventory_stock
  after insert or update on public.products
  for each row execute function public.sync_product_inventory_stock();
