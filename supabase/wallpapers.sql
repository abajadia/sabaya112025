-- Run this script in Supabase SQL editor to (re)create the wallpapers table
-- used by the Settings window.

-- Enable required extensions
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Drop and recreate table
drop table if exists public.wallpapers cascade;

create table public.wallpapers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  image_url text not null,
  label text,
  is_current boolean not null default false
);

comment on table public.wallpapers is 'Liste des fonds d''écran disponibles pour l''interface Sabaya.';

-- Indexes
create index wallpapers_created_at_idx on public.wallpapers (created_at desc);
create unique index wallpapers_one_current_idx on public.wallpapers (is_current) where is_current;

-- Enable RLS
alter table public.wallpapers enable row level security;

-- Drop existing policies if they exist
drop policy if exists "wallpapers_select_all" on public.wallpapers;
drop policy if exists "wallpapers_insert_all" on public.wallpapers;
drop policy if exists "wallpapers_update_all" on public.wallpapers;
drop policy if exists "wallpapers_delete_all" on public.wallpapers;

-- Create RLS policies for all operations (public access)
create policy "wallpapers_select_all"
  on public.wallpapers for select
  using (auth.uid() is not null);

create policy "wallpapers_insert_all"
  on public.wallpapers for insert
  with check (auth.uid() is not null);

create policy "wallpapers_update_all"
  on public.wallpapers for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create policy "wallpapers_delete_all"
  on public.wallpapers for delete
  using (auth.uid() is not null);

-- Create storage bucket for wallpapers
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wallpapers', 'wallpapers', true, 10485760, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id)
do update set
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

-- Drop existing storage policies if they exist
drop policy if exists "wallpapers_storage_select_all" on storage.objects;
drop policy if exists "wallpapers_storage_insert_all" on storage.objects;
drop policy if exists "wallpapers_storage_update_all" on storage.objects;
drop policy if exists "wallpapers_storage_delete_all" on storage.objects;

-- Storage bucket policies (public access for wallpapers bucket)
create policy "wallpapers_storage_select_all"
  on storage.objects for select
  using (bucket_id = 'wallpapers' and auth.role() = 'authenticated');

create policy "wallpapers_storage_insert_all"
  on storage.objects for insert
  with check (bucket_id = 'wallpapers' and auth.role() = 'authenticated');

create policy "wallpapers_storage_update_all"
  on storage.objects for update
  using (bucket_id = 'wallpapers' and auth.role() = 'authenticated')
  with check (bucket_id = 'wallpapers' and auth.role() = 'authenticated');

create policy "wallpapers_storage_delete_all"
  on storage.objects for delete
  using (bucket_id = 'wallpapers' and auth.role() = 'authenticated');
