create table if not exists public.shopify_sync_logs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  depot_id text,
  since timestamptz,
  duration_ms integer,
  orders_processed integer default 0,
  sales_upserted integer default 0,
  line_items_embedded integer default 0,
  shipments_upserted integer default 0,
  product_matches integer default 0,
  pack_matches integer default 0,
  unmatched_lines integer default 0,
  ambiguous_lines integer default 0,
  errors jsonb,
  message text
);

create index if not exists shopify_sync_logs_started_at_idx on public.shopify_sync_logs (started_at desc);
