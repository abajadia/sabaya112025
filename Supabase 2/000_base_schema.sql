-- Supabase reconstruction schema
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";
create extension if not exists "ltree";

create schema if not exists admin;

-- Helper comment: every table stores created_at/by/ip and updated_at/by/ip

-- Helper functions for audit/IP propagation and permissions
create or replace function public.safe_request_ip()
returns inet
language plpgsql
as $$
declare
    raw_headers text;
    headers jsonb;
    forwarded text;
begin
    begin
        raw_headers := current_setting('request.headers', true);
        headers := raw_headers::jsonb;
        forwarded := headers->>'x-forwarded-for';
    exception when others then
        forwarded := null;
    end;

    if forwarded is null then
        return null;
    end if;

    begin
        return trim(split_part(forwarded, ',', 1))::inet;
    exception when others then
        return null;
    end;
end;
$$;

create or replace function public.set_audit_fields()
returns trigger
language plpgsql
as $$
declare
    actor uuid := auth.uid();
    ip inet := public.safe_request_ip();
begin
    if TG_OP = 'INSERT' then
        if new.created_at is null then
            new.created_at := now();
        end if;
        if actor is not null and new.created_by is null then
            new.created_by := actor;
        end if;
        if ip is not null and new.created_ip is null then
            new.created_ip := ip;
        end if;
    end if;

    if new.updated_at is not null then
        new.updated_at := now();
    end if;

    if actor is not null then
        new.updated_by := actor;
    end if;

    if ip is not null then
        new.updated_ip := ip;
    end if;

    return new;
end;
$$;

create or replace function public.has_permission(p_permission_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    claims jsonb;
    actor_role text;
begin
    begin
        claims := current_setting('request.jwt.claims', true)::jsonb;
        actor_role := claims->>'role';
    exception when others then
        claims := '{}'::jsonb;
        actor_role := null;
    end;

    if actor_role in ('service_role', 'supabase_admin') then
        return true;
    end if;

    if auth.uid() is null then
        return false;
    end if;

    return exists (
        select 1
        from user_roles ur
        join role_permissions_cache rpc on rpc.role_id = ur.role_id
        where ur.user_id = auth.uid()
          and rpc.permission_key = p_permission_key
          and rpc.allowed = true
    );
end;
$$;

create type contact_type as enum ('client','fournisseur','consignation','equipe','prestataire','e-commerce','beauty','grossiste');
create type warehouse_type as enum ('sabaya','charifa','consignation','shopify_casa','shopify_tetouan');
create type shipment_type as enum ('commande','retour');
create type shipment_status as enum ('brouillon','commande','arrivage','validee');
create type movement_type as enum ('mouvement','transfert','ajustement');
create type pos_session_status as enum ('open','closed');

-- CONTACTS
create table if not exists contacts (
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

create table if not exists contact_balances (
    id uuid primary key default gen_random_uuid(),
    contact_id uuid not null references contacts(id) on delete cascade,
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

create table if not exists contact_payment_terms (
    id uuid primary key default gen_random_uuid(),
    contact_id uuid not null references contacts(id) on delete cascade,
    payment_condition text,
    default_due_days int,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

-- WAREHOUSES
create table if not exists warehouses (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    type warehouse_type not null,
    address text,
    timezone text default 'Africa/Casablanca',
    settings jsonb default '{}'::jsonb,
    active boolean default true,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create unique index if not exists warehouses_type_key on warehouses(type);

insert into warehouses (id, name, type)
values
    (gen_random_uuid(), 'Sabaya', 'sabaya'),
    (gen_random_uuid(), 'Charifa Beauty', 'charifa'),
    (gen_random_uuid(), 'Consignations', 'consignation'),
    (gen_random_uuid(), 'Shopify Casa', 'shopify_casa'),
    (gen_random_uuid(), 'Shopify Tétouan', 'shopify_tetouan')
on conflict (type) do update set name = excluded.name;

-- CATALOGUE & PACKS
create table if not exists product_categories (
    id uuid primary key default gen_random_uuid(),
    parent_id uuid references product_categories(id) on delete set null,
    name text not null,
    slug text,
    sort_order int default 0,
    path ltree,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists products (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    sku text unique,
    shopify_name text,
    barcode text,
    category_id uuid references product_categories(id),
    supplier_id uuid references contacts(id),
    price_ttc numeric(14,2) not null,
    default_margin numeric(5,2),
    description text,
    image_url text,
    active boolean default true,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists product_suppliers (
    product_id uuid references products(id) on delete cascade,
    supplier_id uuid references contacts(id) on delete cascade,
    is_primary boolean default false,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (product_id, supplier_id)
);

create table if not exists product_prices_history (
    id uuid primary key default gen_random_uuid(),
    product_id uuid references products(id) on delete cascade,
    price_ttc numeric(14,2) not null,
    effective_from timestamptz default now(),
    effective_to timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet
);

create table if not exists product_aliases (
    id uuid primary key default gen_random_uuid(),
    product_id uuid references products(id) on delete cascade,
    alias_text text not null,
    shopify_variant_id text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists product_alerts (
    warehouse_id uuid references warehouses(id) on delete cascade,
    product_id uuid references products(id) on delete cascade,
    alert_threshold int default 0,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (warehouse_id, product_id)
);

create table if not exists product_images (
    id uuid primary key default gen_random_uuid(),
    product_id uuid references products(id) on delete cascade,
    file_path text not null,
    is_primary boolean default false,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists packs (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    shopify_name text,
    price_ttc numeric(14,2) not null,
    photo_url text,
    description text,
    active boolean default true,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists pack_items (
    pack_id uuid references packs(id) on delete cascade,
    product_id uuid references products(id) on delete cascade,
    quantity numeric(10,2) not null,
    position int default 0,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (pack_id, product_id)
);

-- STOCKS & INVENTAIRES
create table if not exists stock_levels (
    product_id uuid references products(id) on delete cascade,
    warehouse_id uuid references warehouses(id) on delete cascade,
    quantity_on_hand numeric(14,2) default 0,
    quantity_reserved numeric(14,2) default 0,
    average_cost numeric(14,4) default 0,
    last_inventory_at timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (product_id, warehouse_id)
);

create table if not exists inbound_shipments (
    id uuid primary key default gen_random_uuid(),
    supplier_id uuid references contacts(id),
    type shipment_type not null,
    status shipment_status not null default 'brouillon',
    order_reference text,
    requested_at timestamptz,
    received_at timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists inbound_lines (
    id uuid primary key default gen_random_uuid(),
    shipment_id uuid references inbound_shipments(id) on delete cascade,
    product_id uuid references products(id),
    quantity numeric(14,2) not null,
    cost_unit numeric(14,4),
    warehouse_distributions jsonb default '[]'::jsonb,
    notes text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists stock_movements (
    id uuid primary key default gen_random_uuid(),
    movement_type movement_type not null,
    source_warehouse_id uuid references warehouses(id),
    target_warehouse_id uuid references warehouses(id),
    reason text,
    status text default 'brouillon',
    source_table text,
    source_id uuid,
    metadata jsonb default '{}'::jsonb,
    processed_at timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists stock_movement_lines (
    id uuid primary key default gen_random_uuid(),
    movement_id uuid references stock_movements(id) on delete cascade,
    product_id uuid references products(id),
    quantity numeric(14,2) not null,
    cost_unit numeric(14,4),
    metadata jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create or replace function public.ensure_stock_level_row(p_product_id uuid, p_warehouse_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if p_product_id is null or p_warehouse_id is null then
        return;
    end if;

    insert into stock_levels (product_id, warehouse_id)
    values (p_product_id, p_warehouse_id)
    on conflict (product_id, warehouse_id) do nothing;
end;
$$;

create or replace function public.log_stock_movement(
    p_product_id uuid,
    p_warehouse_id uuid,
    p_quantity numeric,
    p_movement_type movement_type,
    p_source_table text,
    p_source_id uuid,
    p_metadata jsonb default '{}'::jsonb,
    p_occurred_at timestamptz default now()
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_movement_id uuid;
    v_actor uuid := auth.uid();
begin
    if p_product_id is null or p_warehouse_id is null or p_quantity is null then
        raise exception 'INVALID_STOCK_MOVEMENT_INPUT';
    end if;

    perform public.ensure_stock_level_row(p_product_id, p_warehouse_id);

    insert into stock_movements (
        movement_type,
        source_warehouse_id,
        target_warehouse_id,
        reason,
        status,
        source_table,
        source_id,
        metadata,
        processed_at,
        created_by
    ) values (
        p_movement_type,
        p_warehouse_id,
        null,
        null,
        'completed',
        p_source_table,
        p_source_id,
        p_metadata,
        p_occurred_at,
        v_actor
    ) returning id into v_movement_id;

    insert into stock_movement_lines (
        movement_id,
        product_id,
        quantity,
        cost_unit,
        metadata,
        created_by
    ) values (
        v_movement_id,
        p_product_id,
        p_quantity,
        null,
        p_metadata,
        v_actor
    );

    return v_movement_id;
end;
$$;

create or replace function public.normalize_depot_code(p_input text)
returns warehouse_type
language plpgsql
immutable
as $$
declare
    v_key text;
begin
    if p_input is null then
        return null;
    end if;
    v_key := lower(regexp_replace(p_input, '[^A-Za-z0-9]', '', 'g'));
    if v_key = 'sabaya' then
        return 'sabaya';
    elsif v_key in ('charifa','charifabeauty','charifabeautystore','charifastore') then
        return 'charifa';
    elsif v_key like 'consign%' then
        return 'consignation';
    elsif v_key in ('shopifycasa','shopifycasablanca') then
        return 'shopify_casa';
    elsif v_key in ('shopifytetouan','shopifytet','shopifytetouane') then
        return 'shopify_tetouan';
    end if;
    return null;
end;
$$;

create or replace function public.resolve_warehouse_id_from_depot(p_input text)
returns uuid
language plpgsql
stable
as $$
declare
    v_type warehouse_type;
    v_id uuid;
begin
    v_type := public.normalize_depot_code(p_input);
    if v_type is null then
        return null;
    end if;

    select id into v_id
    from public.warehouses
    where type = v_type
    limit 1;

    return v_id;
end;
$$;

create or replace function public.apply_stock_level_delta(
    p_product_id uuid,
    p_depot text,
    p_quantity numeric,
    p_unit_cost numeric default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_wh uuid;
    v_prev_qty numeric := 0;
    v_prev_avg numeric := 0;
    v_next_qty numeric := 0;
    v_next_avg numeric := 0;
begin
    if p_product_id is null then
        return;
    end if;
    if p_quantity is null or p_quantity = 0 then
        return;
    end if;

    v_wh := public.resolve_warehouse_id_from_depot(p_depot);
    if v_wh is null then
        return;
    end if;

    perform public.ensure_stock_level_row(p_product_id, v_wh);

    select quantity_on_hand, average_cost
      into v_prev_qty, v_prev_avg
      from public.stock_levels
      where product_id = p_product_id and warehouse_id = v_wh
      for update;

    v_prev_qty := coalesce(v_prev_qty, 0);
    v_prev_avg := coalesce(v_prev_avg, 0);
    v_next_qty := greatest(0, v_prev_qty + p_quantity);

    if p_quantity > 0 and p_unit_cost is not null and p_unit_cost > 0 then
        v_next_avg := round(((v_prev_qty * v_prev_avg) + (p_quantity * p_unit_cost)) / greatest(v_next_qty, 1), 4);
    else
        v_next_avg := v_prev_avg;
    end if;

    update public.stock_levels
    set
        quantity_on_hand = v_next_qty,
        average_cost = coalesce(v_next_avg, average_cost),
        last_inventory_at = now(),
        updated_at = now()
    where product_id = p_product_id and warehouse_id = v_wh;
end;
$$;

create or replace function public.apply_stock_distribution(
    p_product_id uuid,
    p_distribution jsonb,
    p_unit_cost numeric,
    p_direction integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    kv record;
    v_qty numeric;
    v_direction integer := coalesce(p_direction, 1);
begin
    if p_product_id is null or p_distribution is null then
        return;
    end if;

    for kv in select key, value from jsonb_each(p_distribution)
    loop
        v_qty := nullif(kv.value #>> '{}', '')::numeric;
        if v_qty is null or v_qty = 0 then
            continue;
        end if;
        perform public.apply_stock_level_delta(
            p_product_id,
            kv.key,
            v_qty * v_direction,
            case when v_direction > 0 then p_unit_cost else null end
        );
    end loop;
end;
$$;

create or replace function public.handle_inbound_line_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_new_status shipment_status;
    v_old_status shipment_status;
begin
    if TG_OP = 'INSERT' then
        select status into v_new_status from public.inbound_shipments where id = NEW.shipment_id;
        if v_new_status = 'validee' then
            perform public.apply_stock_distribution(NEW.product_id, NEW.warehouse_distributions, NEW.cost_unit, 1);
        end if;
        return NEW;
    elsif TG_OP = 'UPDATE' then
        select status into v_new_status from public.inbound_shipments where id = NEW.shipment_id;
        select status into v_old_status from public.inbound_shipments where id = OLD.shipment_id;

        if v_old_status = 'validee' then
            perform public.apply_stock_distribution(OLD.product_id, OLD.warehouse_distributions, OLD.cost_unit, -1);
        end if;
        if v_new_status = 'validee' then
            perform public.apply_stock_distribution(NEW.product_id, NEW.warehouse_distributions, NEW.cost_unit, 1);
        end if;
        return NEW;
    elsif TG_OP = 'DELETE' then
        select status into v_old_status from public.inbound_shipments where id = OLD.shipment_id;
        if v_old_status = 'validee' then
            perform public.apply_stock_distribution(OLD.product_id, OLD.warehouse_distributions, OLD.cost_unit, -1);
        end if;
        return OLD;
    end if;
    return null;
end;
$$;

drop trigger if exists trg_inbound_lines_stock on public.inbound_lines;
create trigger trg_inbound_lines_stock
    after insert or update or delete on public.inbound_lines
    for each row execute function public.handle_inbound_line_stock();

create or replace function public.rebuild_stock_levels_from_inbound()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    rec record;
begin
    truncate table public.stock_levels;

    for rec in
        select l.*
        from public.inbound_lines l
        join public.inbound_shipments s on s.id = l.shipment_id
        where s.status = 'validee'
    loop
        perform public.apply_stock_distribution(rec.product_id, rec.warehouse_distributions, rec.cost_unit, 1);
    end loop;
end;
$$;

create table if not exists consignment_buffers (
    id uuid primary key default gen_random_uuid(),
    partner_contact_id uuid references contacts(id) on delete cascade,
    product_id uuid references products(id) on delete cascade,
    source_depot text default 'consignations',
    partner_depot text,
    quantity_buffer numeric(14,2) default 0,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create index if not exists consignment_buffers_partner_product_idx
    on consignment_buffers (partner_contact_id, product_id);

create table if not exists consignment_loans (
    id uuid primary key default gen_random_uuid(),
    partner_contact_id uuid references contacts(id) on delete cascade,
    product_id uuid references products(id) on delete cascade,
    source_depot text default 'consignations',
    partner_depot text,
    quantity_total numeric(14,2) default 0,
    value_total numeric(14,2) default 0,
    last_declared_at timestamptz,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists consignment_inventories (
    id uuid primary key default gen_random_uuid(),
    partner_contact_id uuid references contacts(id) on delete cascade,
    declared_at timestamptz default now(),
    declared_by uuid,
    total_paid numeric(14,2) default 0,
    payment_mode text,
    notes text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists consignment_inventory_lines (
    id uuid primary key default gen_random_uuid(),
    inventory_id uuid references consignment_inventories(id) on delete cascade,
    product_id uuid references products(id),
    stock_pret numeric(14,2),
    stock_reel numeric(14,2),
    vendu numeric(14,2),
    discount_rate numeric(5,2),
    line_value numeric(14,2),
    rest_to_pay numeric(14,2),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

-- POS
create table if not exists cash_registers (
    id uuid primary key default gen_random_uuid(),
    warehouse_id uuid references warehouses(id),
    name text not null,
    type text default 'standard',
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists pos_sessions (
    id uuid primary key default gen_random_uuid(),
    warehouse_id uuid references warehouses(id) not null,
    register_id uuid references cash_registers(id),
    opened_at timestamptz default now(),
    opened_by uuid,
    status pos_session_status default 'open',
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

create table if not exists cash_movements (
    id uuid primary key default gen_random_uuid(),
    session_id uuid references pos_sessions(id) on delete set null,
    register_id uuid references cash_registers(id),
    warehouse_id uuid references warehouses(id),
    movement_type text not null check (movement_type in ('deposit','withdrawal','adjustment')),
    amount numeric(14,2) not null,
    reason text,
    occurred_at timestamptz default now(),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists pos_carts (
    id uuid primary key default gen_random_uuid(),
    session_id uuid references pos_sessions(id) on delete cascade,
    customer_id uuid references contacts(id),
    state text default 'draft',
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

create table if not exists pos_cart_items (
    id uuid primary key default gen_random_uuid(),
    cart_id uuid references pos_carts(id) on delete cascade,
    product_id uuid references products(id),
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

create table if not exists pos_payments (
    id uuid primary key default gen_random_uuid(),
    cart_id uuid references pos_carts(id) on delete cascade,
    payment_mode text not null,
    amount numeric(14,2) not null,
    payment_ref text,
    paid_at timestamptz default now(),
    currency text default 'MAD',
    cash_register_id uuid references cash_registers(id),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists consignment_payments (
    id uuid primary key default gen_random_uuid(),
    inventory_id uuid references consignment_inventories(id) on delete cascade,
    amount_paid numeric(14,2) not null,
    payment_mode text not null,
    paid_at timestamptz default now(),
    cashier_id uuid,
    cash_register_id uuid references cash_registers(id),
    reference text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

-- SHOPIFY
create table if not exists shopify_sync_states (
    warehouse_id uuid primary key references warehouses(id) on delete cascade,
    last_synced_at timestamptz,
    status text,
    settings jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists shopify_orders (
    id uuid primary key default gen_random_uuid(),
    warehouse_id uuid references warehouses(id),
    shopify_order_id text,
    status text,
    total numeric(14,2),
    shipping_fee numeric(14,2),
    net_amount numeric(14,2),
    synced_at timestamptz,
    raw_payload jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists shopify_order_lines (
    id uuid primary key default gen_random_uuid(),
    order_id uuid references shopify_orders(id) on delete cascade,
    product_id uuid references products(id),
    quantity numeric(14,2),
    price numeric(14,2),
    discount numeric(14,2),
    shipping numeric(14,2),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists shopify_shipments (
    id uuid primary key default gen_random_uuid(),
    order_id uuid references shopify_orders(id) on delete cascade,
    shipping_fee numeric(14,2),
    shipping_zone text,
    postal_code text,
    carrier text,
    tracking_number text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists shopify_sync_logs (
    id uuid primary key default gen_random_uuid(),
    function_name text,
    depot_id text,
    payload jsonb,
    stats jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet
);

-- ACHATS & BUDGETS
create table if not exists expense_families (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    cadence text,
    nature text,
    metric_label text,
    description text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists expense_budget_lines (
    id uuid primary key default gen_random_uuid(),
    family_id uuid references expense_families(id) on delete cascade,
    cadence_period date not null,
    budget_amount numeric(14,2) not null,
    currency text default 'MAD',
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists expenses (
    id uuid primary key default gen_random_uuid(),
    family_id uuid references expense_families(id),
    supplier_id uuid references contacts(id),
    description text,
    cadence_period date,
    amount_actual numeric(14,2),
    currency text default 'MAD',
    status text default 'planifie',
    approval_status text default 'draft',
    approved_by uuid,
    attachment_url text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists expense_attachments (
    id uuid primary key default gen_random_uuid(),
    expense_id uuid references expenses(id) on delete cascade,
    file_path text not null,
    mime_type text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet
);

-- FACTURES
create table if not exists invoices (
    id uuid primary key default gen_random_uuid(),
    invoice_number text unique,
    source text default 'vente_caisse',
    emission_date date,
    due_date date,
    due_days int,
    currency text default 'MAD',
    payment_condition text,
    signature_url text,
    stamp_url text,
    total_estimated numeric(14,2),
    total_net numeric(14,2),
    status text default 'draft',
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists invoice_clients (
    invoice_id uuid primary key references invoices(id) on delete cascade,
    contact_id uuid references contacts(id),
    legal_name text,
    address text,
    phone text,
    email text,
    ice text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists invoice_lines (
    id uuid primary key default gen_random_uuid(),
    invoice_id uuid references invoices(id) on delete cascade,
    product_id uuid references products(id),
    description text,
    quantity numeric(14,2),
    unit_price numeric(14,2),
    tax_rate numeric(5,2),
    discount_value numeric(14,2),
    line_total numeric(14,2),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists invoice_payments (
    id uuid primary key default gen_random_uuid(),
    invoice_id uuid references invoices(id) on delete cascade,
    payment_mode text,
    amount numeric(14,2),
    paid_at timestamptz default now(),
    reference text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists invoice_status_history (
    id uuid primary key default gen_random_uuid(),
    invoice_id uuid references invoices(id) on delete cascade,
    status text not null,
    note text,
    changed_at timestamptz default now(),
    actor_id uuid,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet
);

-- PARAMETRES / ADMIN
create table if not exists wallpapers (
    id uuid primary key default gen_random_uuid(),
    file_path text not null,
    active boolean default true,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists user_preferences (
    user_id uuid primary key,
    transparency_level text,
    wallpaper_id uuid references wallpapers(id),
    default_warehouse_id uuid references warehouses(id),
    filters jsonb default '{}'::jsonb,
    notifications jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists roles (
    id uuid primary key default gen_random_uuid(),
    name text unique not null,
    description text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists permissions (
    id uuid primary key default gen_random_uuid(),
    module text not null,
    action text not null,
    description text,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists role_permissions (
    role_id uuid references roles(id) on delete cascade,
    permission_id uuid references permissions(id) on delete cascade,
    access_level text default 'full',
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (role_id, permission_id)
);

create table if not exists user_roles (
    user_id uuid,
    role_id uuid references roles(id) on delete cascade,
    assigned_at timestamptz default now(),
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet,
    primary key (user_id, role_id)
);

create table if not exists permission_audit_logs (
    id uuid primary key default gen_random_uuid(),
    actor_id uuid,
    role_id uuid references roles(id),
    change_payload jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

create table if not exists role_permissions_cache (
    role_id uuid references roles(id) on delete cascade,
    permission_key text not null,
    allowed boolean not null default false,
    updated_at timestamptz default now(),
    primary key (role_id, permission_key)
);

-- FILE ASSETS
create table if not exists file_assets (
    id uuid primary key default gen_random_uuid(),
    owner_type text,
    owner_id uuid,
    file_path text not null,
    mime_type text,
    metadata jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    created_by uuid,
    created_ip inet,
    updated_at timestamptz default now(),
    updated_by uuid,
    updated_ip inet
);

-- Attach audit triggers automatically to every table exposing audit columns
do $$
declare
    rec record;
begin
    for rec in
        select table_schema, table_name
        from information_schema.tables
        where table_schema = 'public'
    loop
        if exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'created_at'
        ) and exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'updated_at'
        ) and exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'created_by'
        ) and exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'updated_by'
        ) and exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'created_ip'
        ) and exists (
            select 1 from information_schema.columns
            where table_schema = rec.table_schema
              and table_name = rec.table_name
              and column_name = 'updated_ip'
        ) then
            execute format('drop trigger if exists set_audit_fields on %I.%I', rec.table_schema, rec.table_name);
            execute format('create trigger set_audit_fields before insert or update on %I.%I for each row execute function public.set_audit_fields()', rec.table_schema, rec.table_name);
        end if;
    end loop;
end $$;

-- Default RLS policies using role_permissions_cache
do $$
declare
    rec record;
begin
    for rec in
        select * from (
            values
                ('contacts','contacts:read','contacts:write'),
                ('contact_balances','contacts:read','contacts:write'),
                ('contact_payment_terms','contacts:read','contacts:write'),
                ('warehouses','warehouses:read','warehouses:write'),
                ('product_categories','catalog:read','catalog:write'),
                ('products','catalog:read','catalog:write'),
                ('product_suppliers','catalog:read','catalog:write'),
                ('product_prices_history','catalog:read','catalog:write'),
                ('product_aliases','catalog:read','catalog:write'),
                ('product_alerts','inventory:read','inventory:write'),
                ('product_images','catalog:read','catalog:write'),
                ('packs','catalog:read','catalog:write'),
                ('pack_items','catalog:read','catalog:write'),
                ('stock_levels','inventory:read','inventory:write'),
                ('inbound_shipments','inventory:read','inventory:write'),
                ('inbound_lines','inventory:read','inventory:write'),
                ('stock_movements','inventory:read','inventory:write'),
                ('stock_movement_lines','inventory:read','inventory:write'),
                ('consignment_buffers','consignment:read','consignment:write'),
                ('consignment_loans','consignment:read','consignment:write'),
                ('consignment_inventories','consignment:read','consignment:write'),
                ('consignment_inventory_lines','consignment:read','consignment:write'),
                ('consignment_payments','consignment:read','consignment:write'),
                ('cash_registers','pos:read','pos:write'),
                ('pos_sessions','pos:read','pos:write'),
                ('pos_carts','pos:read','pos:write'),
                ('pos_cart_items','pos:read','pos:write'),
                ('pos_payments','pos:read','pos:write'),
                ('cash_movements','pos:read','pos:write'),
                ('shopify_sync_states','shopify:read','shopify:write'),
                ('shopify_orders','shopify:read','shopify:write'),
                ('shopify_order_lines','shopify:read','shopify:write'),
                ('shopify_shipments','shopify:read','shopify:write'),
                ('shopify_sync_logs','shopify:read','shopify:write'),
                ('expense_families','purchases:read','purchases:write'),
                ('expense_budget_lines','purchases:read','purchases:write'),
                ('expenses','purchases:read','purchases:write'),
                ('expense_attachments','purchases:read','purchases:write'),
                ('invoices','invoices:read','invoices:write'),
                ('invoice_clients','invoices:read','invoices:write'),
                ('invoice_lines','invoices:read','invoices:write'),
                ('invoice_payments','invoices:read','invoices:write'),
                ('invoice_status_history','invoices:read','invoices:write'),
                ('wallpapers','settings:read','settings:write'),
                ('user_preferences','settings:read','settings:write'),
                ('roles','admin:read','admin:write'),
                ('permissions','admin:read','admin:write'),
                ('role_permissions','admin:read','admin:write'),
                ('user_roles','admin:read','admin:write'),
                ('permission_audit_logs','admin:read','admin:write'),
                ('role_permissions_cache','admin:read','admin:write'),
                ('file_assets','files:read','files:write')
        ) as perms(table_name, read_perm, write_perm)
    loop
        execute format('alter table if exists public.%I enable row level security', rec.table_name);

        execute format('drop policy if exists %I_select_policy on public.%I', rec.table_name, rec.table_name);
        if rec.read_perm is not null then
            execute format('create policy %I_select_policy on public.%I for select using (public.has_permission(%L))', rec.table_name, rec.table_name, rec.read_perm);
        else
            execute format('create policy %I_select_policy on public.%I for select using (true)', rec.table_name, rec.table_name);
        end if;

        execute format('drop policy if exists %I_insert_policy on public.%I', rec.table_name, rec.table_name);
        if rec.write_perm is not null then
            execute format('create policy %I_insert_policy on public.%I for insert with check (public.has_permission(%L))', rec.table_name, rec.table_name, rec.write_perm);
        else
            execute format('create policy %I_insert_policy on public.%I for insert with check (true)', rec.table_name, rec.table_name);
        end if;

        execute format('drop policy if exists %I_update_policy on public.%I', rec.table_name, rec.table_name);
        if rec.write_perm is not null then
            execute format('create policy %I_update_policy on public.%I for update using (public.has_permission(%L)) with check (public.has_permission(%L))', rec.table_name, rec.table_name, rec.write_perm, rec.write_perm);
        else
            execute format('create policy %I_update_policy on public.%I for update using (true) with check (true)', rec.table_name, rec.table_name);
        end if;

        execute format('drop policy if exists %I_delete_policy on public.%I', rec.table_name, rec.table_name);
        if rec.write_perm is not null then
            execute format('create policy %I_delete_policy on public.%I for delete using (public.has_permission(%L))', rec.table_name, rec.table_name, rec.write_perm);
        else
            execute format('create policy %I_delete_policy on public.%I for delete using (true)', rec.table_name, rec.table_name);
        end if;
    end loop;
end $$;
