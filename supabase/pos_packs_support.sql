-- POS packs enablement
-- Run this migration in Supabase after deploying the new POS code.

begin;

alter table public.sale_lines
  add column if not exists pack_id uuid references public.packs(id) on delete set null;

alter table public.sale_lines
  drop constraint if exists sale_lines_product_or_pack;

alter table public.sale_lines
  add constraint sale_lines_product_or_pack
  check (product_id is not null or pack_id is not null);

create index if not exists sale_lines_pack_id_idx on public.sale_lines (pack_id);

create or replace function public.decrement_inventory_stock(
  p_product_id uuid,
  p_depot_id text,
  p_quantity numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_stock jsonb;
  v_depot_qty numeric;
begin
  if p_product_id is null or p_depot_id is null then
    return;
  end if;

  if coalesce(p_quantity, 0) = 0 then
    return;
  end if;

  select depot_quantities
    into v_current_stock
  from public.inventory_stock
  where product_id = p_product_id;

  if v_current_stock is null then
    return;
  end if;

  v_depot_qty := coalesce((v_current_stock ->> p_depot_id)::numeric, 0);
  v_depot_qty := v_depot_qty - coalesce(p_quantity, 0);

  v_current_stock := jsonb_set(
    coalesce(v_current_stock, '{}'::jsonb),
    array[p_depot_id],
    to_jsonb(v_depot_qty)
  );

  update public.inventory_stock
  set
    depot_quantities = v_current_stock,
    total_quantity = (
      select sum((value)::numeric)
      from jsonb_each_text(v_current_stock)
    ),
    updated_at = now()
  where product_id = p_product_id;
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

  select depot_id into v_sale_depot_id
  from public.sales
  where id = new.sale_id;

  if v_sale_depot_id is null then
    return new;
  end if;

  v_line_quantity := coalesce(new.quantity, 0);
  if v_line_quantity = 0 then
    return new;
  end if;

  if new.product_id is not null then
    perform public.decrement_inventory_stock(new.product_id, v_sale_depot_id, v_line_quantity);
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
    end loop;
  end if;

  return new;
end;
$$;

commit;
