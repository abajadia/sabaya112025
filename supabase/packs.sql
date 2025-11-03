-- Packs table schema for Supabase
create extension if not exists "uuid-ossp";

create table if not exists public.packs (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  shopify_name text,
  image text,
  price numeric(12, 2),
  items jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create or replace function public.handle_timestamp_update()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_packs_updated_at on public.packs;

create trigger trg_packs_updated_at
before update on public.packs
for each row execute function public.handle_timestamp_update();

alter table public.packs enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'packs'
      and policyname = 'auth_select_packs'
  ) then
    create policy "auth_select_packs"
    on public.packs
    for select
    to authenticated
    using (auth.uid() is not null);
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'packs'
      and policyname = 'auth_insert_packs'
  ) then
    create policy "auth_insert_packs"
    on public.packs
    for insert
    to authenticated
    with check (auth.uid() is not null);
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'packs'
      and policyname = 'auth_update_packs'
  ) then
    create policy "auth_update_packs"
    on public.packs
    for update
    to authenticated
    using (auth.uid() is not null)
    with check (auth.uid() is not null);
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'packs'
      and policyname = 'auth_delete_packs'
  ) then
    create policy "auth_delete_packs"
    on public.packs
    for delete
    to authenticated
    using (auth.uid() is not null);
  end if;
end
$$;

create index if not exists packs_items_gin_idx
on public.packs using gin (items jsonb_path_ops);
