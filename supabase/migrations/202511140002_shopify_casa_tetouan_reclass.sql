-- Helper to classify Shopify depots based on shipping fee decimals
drop function if exists public.classify_shopify_sale_depot cascade;
create or replace function public.classify_shopify_sale_depot(
  p_depot_id text,
  p_sale_date timestamptz,
  p_shipping_fee numeric
)
returns text
language plpgsql
as $$
declare
  v_cutoff timestamptz := timestamptz '2025-11-10 12:00:00+00';
begin
  if p_depot_id is null then
    return null;
  end if;

  if p_depot_id not in ('shopifyCasa', 'shopifyTetouan') then
    return p_depot_id;
  end if;

  if p_sale_date is null or p_sale_date < v_cutoff then
    return 'shopifyCasa';
  end if;

  if p_shipping_fee is null then
    return 'shopifyCasa';
  end if;

  if p_shipping_fee <> trunc(p_shipping_fee) then
    return 'shopifyTetouan';
  end if;

  return 'shopifyCasa';
end;
$$;

-- Replace Shopify views to rely on the helper classification
create or replace view public.sales_shopify_casa as
  select s.*
  from public.sales s
  left join public.shopify_shipments ss on ss.sale_id = s.id
  where public.classify_shopify_sale_depot(s.depot_id, s.sale_date, ss.shipping_fee) = 'shopifyCasa';
comment on view public.sales_shopify_casa is 'Ventes Shopify Casa uniquement (lecture seule, classification basée sur les frais de livraison).';

create or replace view public.sales_shopify_tetouan as
  select s.*
  from public.sales s
  left join public.shopify_shipments ss on ss.sale_id = s.id
  where public.classify_shopify_sale_depot(s.depot_id, s.sale_date, ss.shipping_fee) = 'shopifyTetouan';
comment on view public.sales_shopify_tetouan is 'Ventes Shopify Tétouan uniquement (lecture seule, classification basée sur les frais de livraison).';

-- Keep resolve_sale_stock_depot in sync with the helper
create or replace function public.resolve_sale_stock_depot(p_sale_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_resolved_depot text;
begin
  if p_sale_id is null then
    return null;
  end if;

  select public.classify_shopify_sale_depot(s.depot_id, s.sale_date, ss.shipping_fee)
    into v_resolved_depot
  from public.sales s
  left join public.shopify_shipments ss on ss.sale_id = s.id
  where s.id = p_sale_id;

  if not found then
    return null;
  end if;

  return v_resolved_depot;
end;
$$;

-- Reclassify Shopify sales according to shipping fee decimals
with classified as (
  select
    s.id,
    public.classify_shopify_sale_depot(s.depot_id, s.sale_date, ss.shipping_fee) as target_depot
  from public.sales s
  left join public.shopify_shipments ss on ss.sale_id = s.id
  where s.depot_id in ('shopifyCasa', 'shopifyTetouan')
)
update public.sales s
set depot_id = c.target_depot
from classified c
where s.id = c.id
  and c.target_depot is not null
  and s.depot_id is distinct from c.target_depot;
