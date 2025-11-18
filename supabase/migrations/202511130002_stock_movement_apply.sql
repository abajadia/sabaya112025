-- Incremental stock reconciliation when new stock movements are logged.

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
