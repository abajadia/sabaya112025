alter table if exists public.packs
  add column if not exists shopify_name text;
