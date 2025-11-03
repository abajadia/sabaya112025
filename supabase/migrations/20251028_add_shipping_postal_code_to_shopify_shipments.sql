alter table public.shopify_shipments
  add column if not exists shipping_postal_code text;

comment on column public.shopify_shipments.shipping_postal_code is
  'Code postal de livraison (normalisé) associé à la commande Shopify.';
