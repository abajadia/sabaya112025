begin;

create schema if not exists legacy_migration;

drop table if exists legacy_migration.contacts_snapshot cascade;
create table legacy_migration.contacts_snapshot as
select * from public.contacts;

drop table if exists public.contact_balances cascade;
drop table if exists public.contact_payment_terms cascade;
drop table if exists public.contacts cascade;

create table public.contacts (
    id uuid primary key default gen_random_uuid(),
    display_name text not null,
    type contact_type not null,
    company_name text,
    phone text,
    email text,
    role_title text,
    ice text,
    city text,
    address text,
    note text,
    solde_initial numeric(14,2) default 0,
    solde_initial_is_credit boolean default true,
    flags jsonb default '{}'::jsonb,
    status text default 'active',
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

insert into public.contacts (
    id,
    display_name,
    type,
    company_name,
    phone,
    email,
    role_title,
    ice,
    city,
    address,
    note,
    solde_initial,
    solde_initial_is_credit,
    created_at,
    updated_at
)
select
    cs.id,
    coalesce(nullif(cs.full_name, ''), nullif(cs.company, ''), 'Contact ' || row_number() over (order by cs.created_at)),
    (case
        when lower(coalesce(cs.category, '')) in ('fournisseur','suppliers') then 'fournisseur'
        when lower(coalesce(cs.category, '')) in ('consignation','consignations') then 'consignation'
        when lower(coalesce(cs.category, '')) in ('equipe','team') then 'equipe'
        when lower(coalesce(cs.category, '')) in ('prestataire','provider') then 'prestataire'
        when lower(coalesce(cs.category, '')) in ('e-commerce','ecommerce','shopify') then 'e-commerce'
        when lower(coalesce(cs.category, '')) in ('beauty','beauté') then 'beauty'
        when lower(coalesce(cs.category, '')) in ('grossiste','grossistes') then 'grossiste'
        else 'client'
     end)::contact_type,
    nullif(cs.company, ''),
    nullif(cs.phone, ''),
    nullif(cs.email, ''),
    nullif(cs.role, ''),
    nullif(cs.ice, ''),
    nullif(cs.city, ''),
    nullif(cs.address, ''),
    nullif(cs.notes, ''),
    coalesce(cs.initial_balance_mad, 0),
    coalesce(cs.initial_balance_mad, 0) >= 0,
    coalesce(cs.created_at, now()),
    coalesce(cs.created_at, now())
from legacy_migration.contacts_snapshot cs;

create table public.contact_balances (
    id uuid primary key default gen_random_uuid(),
    contact_id uuid not null references public.contacts(id) on delete cascade,
    balance_type text not null,
    amount numeric(14,2) default 0,
    currency text default 'MAD',
    last_reconciled_at timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

insert into public.contact_balances (
    contact_id,
    balance_type,
    amount,
    currency,
    created_at,
    updated_at
)
select
    c.id,
    'initial',
    c.solde_initial,
    'MAD',
    c.created_at,
    c.updated_at
from public.contacts c
where c.solde_initial <> 0;

commit;
