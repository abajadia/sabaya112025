begin;

create schema if not exists legacy_migration;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='products_new') then
    -- already renamed
  elsif exists (select 1 from information_schema.tables where table_schema='public' and table_name='products') then
    execute 'alter table public.products rename to products_new';
  end if;

  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='packs_new') then
  elsif exists (select 1 from information_schema.tables where table_schema='public' and table_name='packs') then
    execute 'alter table public.packs rename to packs_new';
  end if;

  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='pack_items_new') then
  elsif exists (select 1 from information_schema.tables where table_schema='public' and table_name='pack_items') then
    execute 'alter table public.pack_items rename to pack_items_new';
  end if;
end $$;

DROP VIEW IF EXISTS public.products cascade;
DROP VIEW IF EXISTS public.packs cascade;

CREATE VIEW public.products AS
SELECT
  pn.id,
  pn.name,
  pn.image_url AS image,
  pn.price_ttc AS price,
  '[]'::jsonb AS items,
  pn.created_at,
  pn.updated_at,
  pn.shopify_name
FROM public.products_new pn;

CREATE VIEW public.packs AS
SELECT
  pk.id,
  pk.name,
  pk.photo_url AS image,
  pk.price_ttc AS price,
  '[]'::jsonb AS items,
  pk.created_at,
  pk.updated_at,
  pk.shopify_name
FROM public.packs_new pk;

commit;
