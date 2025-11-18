create table if not exists public.product_shopify_aliases (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  alias text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists product_shopify_alias_unique on public.product_shopify_aliases (product_id, alias);

alter table public.product_shopify_aliases enable row level security;
create policy product_shopify_aliases_rw on public.product_shopify_aliases for all using (auth.uid() is not null) with check (auth.uid() is not null);
