alter table if exists public.inventory_stock
  add column if not exists depot_costs jsonb default '{}'::jsonb;
