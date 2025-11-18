-- Keep inventory_stock in sync when products are created or updated.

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
