alter table public.shopify_shipments
  add column if not exists shipping_fee numeric(14,2);

comment on column public.shopify_shipments.shipping_fee is 'Montant total des frais de livraison (en devise de la boutique).';
