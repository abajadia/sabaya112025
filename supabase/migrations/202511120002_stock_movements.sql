-- Stock movement ledger + triggers
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  depot_id text not null,
  quantity numeric(18, 4) not null,
  kind text not null check (kind in ('arrival','return','transfer_in','transfer_out','sale','adjustment')),
  reference_id uuid,
  reference_table text,
  meta jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_product_idx on public.stock_movements (product_id);
create index if not exists stock_movements_depot_idx on public.stock_movements (depot_id);
create index if not exists stock_movements_kind_idx on public.stock_movements (kind);
create index if not exists stock_movements_occurred_idx on public.stock_movements (occurred_at desc);

create or replace function public.log_stock_movement(
  p_product_id uuid,
  p_depot_id text,
  p_quantity numeric,
  p_kind text,
  p_reference_id uuid default null,
  p_reference_table text default null,
  p_meta jsonb default null,
  p_occurred_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_product_id is null or p_depot_id is null or coalesce(p_quantity, 0) = 0 then
    return;
  end if;

  if p_kind not in ('arrival','return','transfer_in','transfer_out','sale','adjustment') then
    raise warning 'log_stock_movement: invalid kind %', p_kind;
    return;
  end if;

  insert into public.stock_movements (
    product_id,
    depot_id,
    quantity,
    kind,
    reference_id,
    reference_table,
    meta,
    occurred_at
  ) values (
    p_product_id,
    trim(p_depot_id),
    p_quantity,
    p_kind,
    p_reference_id,
    p_reference_table,
    p_meta,
    coalesce(p_occurred_at, now())
  );
end;
$$;

create or replace function public.sync_stock_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_depot_id text;
  v_table_exists boolean;
  v_line_quantity numeric;
  v_pack_items jsonb;
  v_item record;
  v_component_product uuid;
  v_component_qty numeric;
  v_component_text text;
begin
  select exists (
    select from information_schema.tables
    where table_schema = 'public'
    and table_name = 'inventory_stock'
  ) into v_table_exists;

  if not v_table_exists then
    return new;
  end if;

  select public.resolve_sale_stock_depot(new.sale_id) into v_sale_depot_id;

  if v_sale_depot_id is null then
    return new;
  end if;

  v_line_quantity := coalesce(new.quantity, 0);
  if v_line_quantity = 0 then
    return new;
  end if;

  if new.product_id is not null then
    perform public.decrement_inventory_stock(new.product_id, v_sale_depot_id, v_line_quantity);
    perform public.log_stock_movement(
      new.product_id,
      v_sale_depot_id,
      -v_line_quantity,
      'sale',
      new.sale_id,
      'sale_lines',
      jsonb_build_object('sale_line_id', new.id)
    );
    return new;
  end if;

  if new.pack_id is not null then
    select items
      into v_pack_items
    from public.packs
    where id = new.pack_id;

    if v_pack_items is null then
      return new;
    end if;

    for v_item in
      select jsonb_array_elements(v_pack_items) as item
    loop
      v_component_text := coalesce(
        v_item.item ->> 'productId',
        v_item.item ->> 'product_id',
        v_item.item ->> 'id',
        v_item.item ->> 'product'
      );

      if v_component_text is null then
        continue;
      end if;

      begin
        v_component_product := v_component_text::uuid;
      exception
        when others then
          continue;
      end;

      v_component_qty := coalesce(nullif(v_item.item ->> 'quantity', '')::numeric, 1);
      if v_component_qty <= 0 then
        v_component_qty := 1;
      end if;

      perform public.decrement_inventory_stock(
        v_component_product,
        v_sale_depot_id,
        v_line_quantity * v_component_qty
      );
      perform public.log_stock_movement(
        v_component_product,
        v_sale_depot_id,
        -v_line_quantity * v_component_qty,
        'sale',
        new.sale_id,
        'sale_lines',
        jsonb_build_object('sale_line_id', new.id, 'pack_id', new.pack_id)
      );
    end loop;

    return new;
  end if;

  return new;
end;
$$;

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
