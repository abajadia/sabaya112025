-- Sabaya contacts bootstrap
-- Run in the Supabase SQL editor or via `psql` to recreate the contacts table
-- used by the desktop Contacts window.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Drop and recreate for local development resets.
drop table if exists public.contacts cascade;

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  full_name text not null,
  company text,
  category text not null,
  phone text not null,
  email text,
  role text,
  ice text,
  city text,
  initial_balance_mad numeric(14,2) default 0,
  notes text
);

comment on table public.contacts is 'Contacts CRM pour Sabaya (clients, fournisseurs, équipe).';
comment on column public.contacts.initial_balance_mad is 'Situation initiale en dirhams marocains (MAD).';

create index contacts_created_at_idx on public.contacts (created_at desc);
create index contacts_category_idx on public.contacts (category);
create index contacts_full_name_idx on public.contacts ((lower(full_name)));
create index contacts_company_idx on public.contacts ((lower(company)));
create index contacts_email_idx on public.contacts ((lower(email))) where email is not null;

alter table public.contacts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'contacts' and policyname = 'auth_read_contacts'
  ) then
    create policy auth_read_contacts on public.contacts for select using (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'contacts' and policyname = 'auth_insert_contacts'
  ) then
    create policy auth_insert_contacts on public.contacts for insert with check (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'contacts' and policyname = 'auth_update_contacts'
  ) then
    create policy auth_update_contacts on public.contacts for update using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'contacts' and policyname = 'auth_delete_contacts'
  ) then
    create policy auth_delete_contacts on public.contacts for delete using (auth.uid() is not null);
  end if;
end $$;

insert into public.contacts (full_name, company, category, phone, email, role, ice, city, initial_balance_mad)
values
  ('Amina El Mansouri', 'Sabaya', 'E-commerce', '+212 6 12 34 56 78', 'amina@sabaya.co', 'Directrice commerciale', '0012345670001', 'Casablanca', 0),
  ('Youssef Haddad', 'Haddad SARL', 'Grossistes', '+212 6 23 45 67 89', 'y.haddad@haddad.ma', 'Responsable des achats', '0023456780002', 'Fès', 0),
  ('Samira Benali', 'Benali & Co', 'Équipe', '+212 6 98 76 54 32', 'samira@benali.co', 'Gestionnaire de compte', '0034567890003', 'Rabat', 0),
  ('Karim B.', 'KB Import', 'Fournisseurs', '+212 6 55 44 33 22', 'kb@kbimport.ma', 'CEO', '0045678900004', 'Casablanca', 0),
  ('Nadia T.', 'NT Consulting', 'Consignation', '+212 6 77 88 99 00', 'nadia@ntconsulting.ma', 'Consultante', '0056789000005', 'Marrakech', 0);
