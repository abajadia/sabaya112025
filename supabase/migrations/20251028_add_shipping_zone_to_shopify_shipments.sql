alter table public.shopify_shipments
  add column if not exists shipping_zone text;

comment on column public.shopify_shipments.shipping_zone is 'Zone de livraison Shopify (intitulé du tarif ou code de zone).';
