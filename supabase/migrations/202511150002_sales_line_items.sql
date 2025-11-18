-- 2025-11-15: Embed sale line items directly on public.sales
begin;

alter table public.sales
  add column if not exists line_items jsonb not null default '[]'::jsonb;

do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'sale_lines'
  ) then
    execute $copy_sl$
      update public.sales s
      set line_items = coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', sl.id,
            'product_id', sl.product_id,
            'pack_id', sl.pack_id,
            'product_name', sl.product_name,
            'quantity', sl.quantity,
            'unit_price', sl.unit_price,
            'total_price', sl.total_price,
            'created_at', sl.created_at
          )
          order by sl.created_at, sl.id
        )
        from public.sale_lines sl
        where sl.sale_id = s.id
      ), '[]'::jsonb)
      where exists (select 1 from public.sale_lines where sale_id = s.id);
    $copy_sl$;
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'sale_lines'
  ) then
    execute 'drop trigger if exists trg_sale_lines_stock on public.sale_lines';
    execute 'drop table if exists public.sale_lines cascade';
  end if;
end;
$$;

alter table public.shopify_shipments drop constraint if exists shopify_shipments_sale_id_fkey;

alter table public.sales rename to sales_legacy;

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_number text,
  depot_id text not null,
  contact_id uuid references public.contacts(id) on delete set null,
  subtotal_amount numeric(14,2) not null default 0,
  discount_amount numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null default 0,
  payment_method text,
  notes text,
  line_items jsonb not null default '[]'::jsonb,
  sale_date timestamptz not null default now(),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_depot_id_check check (depot_id in ('sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan'))
) partition by list (depot_id);

create table public.sales_sabaya partition of public.sales for values in ('sabaya');
create table public.sales_charifa partition of public.sales for values in ('charifa');
create table public.sales_consignations partition of public.sales for values in ('consignations');
create table public.sales_shopify_casa partition of public.sales for values in ('shopifyCasa');
create table public.sales_shopify_tetouan partition of public.sales for values in ('shopifyTetouan');

create index sales_depot_id_idx on public.sales (depot_id);
create index sales_contact_id_idx on public.sales (contact_id);
create index sales_sale_date_idx on public.sales (sale_date desc);
create index sales_created_at_idx on public.sales (created_at desc);

insert into public.sales (
  id,
  sale_number,
  depot_id,
  contact_id,
  subtotal_amount,
  discount_amount,
  total_amount,
  payment_method,
  notes,
  line_items,
  sale_date,
  created_by,
  created_at,
  updated_at
)
select
  id,
  sale_number,
  depot_id,
  contact_id,
  subtotal_amount,
  discount_amount,
  total_amount,
  payment_method,
  notes,
  line_items,
  sale_date,
  created_by,
  created_at,
  updated_at
from public.sales_legacy;

drop table if exists public.sales_legacy cascade;

alter table public.shopify_shipments
  add constraint shopify_shipments_sale_id_fkey
  foreign key (sale_id) references public.sales(id) on delete cascade;

create or replace function public.sync_stock_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_depot_id text;
  v_table_exists boolean;
  v_line record;
  v_pack_items jsonb;
  v_component record;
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

  select public.resolve_sale_stock_depot(new.id) into v_sale_depot_id;
  if v_sale_depot_id is null then
    return new;
  end if;

  for v_line in
    select *
    from jsonb_to_recordset(coalesce(new.line_items, '[]'::jsonb)) as li(
      id uuid,
      product_id uuid,
      pack_id uuid,
      product_name text,
      quantity numeric,
      unit_price numeric,
      total_price numeric
    )
  loop
    if coalesce(v_line.quantity, 0) = 0 then
      continue;
    end if;

    if v_line.product_id is not null then
      perform public.decrement_inventory_stock(v_line.product_id, v_sale_depot_id, v_line.quantity);
      perform public.log_stock_movement(
        v_line.product_id,
        v_sale_depot_id,
        -v_line.quantity,
        'sale',
        new.id,
        'sales',
        jsonb_build_object('sale_line_id', v_line.id, 'product_name', v_line.product_name)
      );
      continue;
    end if;

    if v_line.pack_id is null then
      continue;
    end if;

    select items
      into v_pack_items
    from public.packs
    where id = v_line.pack_id;

    if v_pack_items is null then
      continue;
    end if;

    for v_component in
      select jsonb_array_elements(v_pack_items) as item
    loop
      v_component_text := coalesce(
        v_component.item ->> 'productId',
        v_component.item ->> 'product_id',
        v_component.item ->> 'id',
        v_component.item ->> 'product'
      );

      if v_component_text is null then
        continue;
      end if;

      begin
        v_component_product := v_component_text::uuid;
      exception
        when others then
          v_component_product := null;
      end;

      if v_component_product is null then
        continue;
      end if;

      v_component_qty := coalesce(nullif(v_component.item ->> 'quantity', '')::numeric, 1);
      if v_component_qty <= 0 then
        v_component_qty := 1;
      end if;

      perform public.decrement_inventory_stock(
        v_component_product,
        v_sale_depot_id,
        v_line.quantity * v_component_qty
      );
      perform public.log_stock_movement(
        v_component_product,
        v_sale_depot_id,
        -v_line.quantity * v_component_qty,
        'sale',
        new.id,
        'sales',
        jsonb_build_object('sale_line_id', v_line.id, 'pack_id', v_line.pack_id)
      );
    end loop;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_sales_generate_number on public.sales;
drop trigger if exists trg_sales_updated_at on public.sales;
drop trigger if exists trg_sales_stock on public.sales;
drop trigger if exists trg_sales_cash_movement on public.sales;

create trigger trg_sales_generate_number
  before insert on public.sales
  for each row execute function public.generate_sale_number();

create trigger trg_sales_updated_at
  before update on public.sales
  for each row execute function public.update_updated_at();

create trigger trg_sales_stock
  after insert on public.sales
  for each row execute function public.sync_stock_on_sale();

create trigger trg_sales_cash_movement
  after insert on public.sales
  for each row execute function public.create_cash_movement_on_sale();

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

alter table public.sales enable row level security;
drop policy if exists "sales_authenticated_all" on public.sales;
create policy "sales_authenticated_all" on public.sales for all using (auth.uid() is not null) with check (auth.uid() is not null);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'shopify_sync_logs'
      and column_name = 'sale_lines_upserted'
  ) then
    alter table public.shopify_sync_logs
      rename column sale_lines_upserted to line_items_embedded;
  end if;
end;
$$;

commit;
