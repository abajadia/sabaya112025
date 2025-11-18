begin;

create schema if not exists legacy_migration;

drop table if exists legacy_migration.sales_snapshot cascade;
create table legacy_migration.sales_snapshot as
select * from public.sales;

insert into public.warehouses (id, name, type)
values ('00000000-0000-0000-0000-000000000000', 'Unknown', 'sabaya')
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'pos_session_status') then
    create type pos_session_status as enum ('open','closed');
  end if;
end $$;

drop table if exists public.pos_payments cascade;
drop table if exists public.pos_cart_items cascade;
drop table if exists public.pos_carts cascade;
drop table if exists public.pos_sessions cascade;

create table public.pos_sessions (
    id uuid primary key,
    warehouse_id uuid references public.warehouses(id),
    register_id uuid,
    opened_at timestamptz not null,
    opened_by uuid,
    status pos_session_status default 'closed',
    opening_balance numeric(14,2) default 0,
    closed_at timestamptz,
    closed_by uuid,
    closing_balance numeric(14,2),
    expected_balance numeric(14,2),
    discrepancy numeric(14,2),
    closing_notes text,
    total_sales_count int default 0,
    notes text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table public.pos_carts (
    id uuid primary key,
    session_id uuid references public.pos_sessions(id) on delete cascade,
    customer_id uuid,
    state text default 'completed',
    payment_mode text,
    total_gross numeric(14,2) default 0,
    total_discount numeric(14,2) default 0,
    total_net numeric(14,2) default 0,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table public.pos_cart_items (
    id uuid primary key,
    cart_id uuid references public.pos_carts(id) on delete cascade,
    product_id uuid,
    quantity numeric(14,2) not null,
    unit_price numeric(14,2) not null,
    discount_value numeric(14,2) default 0,
    row_total numeric(14,2) not null,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table public.pos_payments (
    id uuid primary key,
    cart_id uuid references public.pos_carts(id) on delete cascade,
    payment_mode text not null,
    amount numeric(14,2) not null,
    payment_ref text,
    paid_at timestamptz default now(),
    currency text default 'MAD',
    cash_register_id uuid,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

drop table if exists legacy_migration.pos_session_map;
create table legacy_migration.pos_session_map as
select
    gen_random_uuid() as session_id,
    coalesce(w.id, '00000000-0000-0000-0000-000000000000'::uuid) as warehouse_id,
    d.sale_day as session_day,
    d.depot_id
from (
    select
        depot_id,
        date_trunc('day', sale_date) as sale_day
    from legacy_migration.sales_snapshot
    group by depot_id, date_trunc('day', sale_date)
) d
left join public.warehouses w
  on lower(w.name) = lower(d.depot_id)
  or lower(w.type::text) = lower(d.depot_id);

insert into public.pos_sessions (
    id, warehouse_id, register_id, opened_at, status,
    opening_balance, closed_at, closing_balance,
    expected_balance, discrepancy, total_sales_count, notes
)
select
    sm.session_id,
    sm.warehouse_id,
    null,
    sm.session_day,
    'closed',
    0,
    sm.session_day + interval '23 hours',
    sum(s.total_amount),
    sum(s.total_amount),
    0,
    count(*)::int,
    concat('Legacy session ', sm.depot_id, ' ', sm.session_day::date)
from legacy_migration.pos_session_map sm
join legacy_migration.sales_snapshot s
  on sm.depot_id = s.depot_id
 and sm.session_day = date_trunc('day', s.sale_date)
group by sm.session_id, sm.warehouse_id, sm.session_day, sm.depot_id;

insert into public.pos_carts (
    id, session_id, customer_id, payment_mode,
    total_gross, total_discount, total_net,
    created_at, updated_at
)
select
    s.id,
    sm.session_id,
    s.contact_id,
    s.payment_method,
    coalesce(s.subtotal_amount, 0),
    coalesce(s.discount_amount, 0),
    coalesce(s.total_amount, 0),
    coalesce(s.sale_date, now()),
    coalesce(s.updated_at, s.sale_date, now())
from legacy_migration.sales_snapshot s
join legacy_migration.pos_session_map sm
  on sm.depot_id = s.depot_id
 and sm.session_day = date_trunc('day', s.sale_date);

insert into public.pos_cart_items (
    id, cart_id, product_id, quantity, unit_price, discount_value, row_total,
    created_at, updated_at
)
select
    gen_random_uuid(),
    s.id,
    (item->>'product_id')::uuid,
    coalesce((item->>'quantity')::numeric, 1),
    coalesce((item->>'unit_price')::numeric, 0),
    coalesce((item->>'discount')::numeric, 0),
    coalesce((item->>'row_total')::numeric,
             coalesce((item->>'quantity')::numeric, 1) * coalesce((item->>'unit_price')::numeric, 0) - coalesce((item->>'discount')::numeric, 0)),
    coalesce(s.sale_date, now()),
    coalesce(s.updated_at, s.sale_date, now())
from legacy_migration.sales_snapshot s
cross join lateral jsonb_array_elements(coalesce(s.line_items, '[]'::jsonb)) item;

insert into public.pos_payments (
    id, cart_id, payment_mode, amount, paid_at
)
select
    gen_random_uuid(),
    s.id,
    coalesce(s.payment_method, 'cash'),
    coalesce(s.total_amount, 0),
    coalesce(s.sale_date, now())
from legacy_migration.sales_snapshot s;

commit;
