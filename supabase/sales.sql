-- Sabaya sales and cash register bootstrap
-- Execute in Supabase SQL editor to create sales, cash register, and related tables

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Drop existing functions and triggers first
drop function if exists public.sync_stock_on_sale cascade;
drop function if exists public.decrement_inventory_stock cascade;
drop function if exists public.generate_sale_number cascade;
drop function if exists public.update_updated_at cascade;
drop function if exists public.create_cash_movement_on_sale cascade;

-- Drop existing tables
drop table if exists public.cash_movements cascade;
drop table if exists public.cash_register cascade;
drop table if exists public.shopify_shipments cascade;
drop table if exists public.sale_lines cascade;
drop table if exists public.sales cascade;

-- ============================================================================
-- SALES TABLE
-- ============================================================================
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_number text,
  depot_id text not null,
  contact_id uuid references public.contacts(id) on delete set null,
  subtotal_amount numeric(14,2) not null default 0,
  discount_amount numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null default 0,
  payment_method text,
  notes text,
  sale_date timestamptz not null default now(),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_depot_id_check check (depot_id in ('sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan'))
);

comment on table public.sales is 'Ventes par dépôt avec référence client et montants';
comment on column public.sales.depot_id is 'Identifiant du dépôt (sabaya, charifa, consignations, shopifyCasa, shopifyTetouan)';
comment on column public.sales.contact_id is 'Référence au contact (client/grossiste/partenaire)';
comment on column public.sales.sale_number is 'Numéro de vente généré automatiquement';

create index sales_depot_id_idx on public.sales (depot_id);
create index sales_contact_id_idx on public.sales (contact_id);
create index sales_sale_date_idx on public.sales (sale_date desc);
create index sales_created_at_idx on public.sales (created_at desc);

-- ============================================================================
-- SALE LINES TABLE
-- ============================================================================
create table public.sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  pack_id uuid references public.packs(id) on delete set null,
  product_name text,
  quantity numeric(14,4) not null,
  unit_price numeric(14,2) not null,
  total_price numeric(14,2) not null,
  created_at timestamptz not null default now(),
  constraint sale_lines_product_or_pack check (product_id is not null or pack_id is not null)
);

comment on table public.sale_lines is 'Lignes de vente détaillant les produits vendus';
comment on column public.sale_lines.product_name is 'Nom du produit au moment de la vente (dénormalisé pour historique)';
comment on column public.sale_lines.pack_id is 'Référence au pack vendu lorsque la ligne correspond à un pack';

create index sale_lines_sale_id_idx on public.sale_lines (sale_id);
create index sale_lines_product_id_idx on public.sale_lines (product_id);
create index sale_lines_pack_id_idx on public.sale_lines (pack_id);

-- ============================================================================
-- SHOPIFY SHIPPING DETAILS
-- ============================================================================
create table public.shopify_shipments (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  shopify_order_id text not null,
  shipping_address jsonb,
  shipping_lines jsonb,
  shipping_fee numeric(14,2),
  shipping_zone text,
  shipping_postal_code text,
  fulfillments jsonb,
  delivery_status text,
  tracking_numbers text[],
  raw_order jsonb,
  synced_at timestamptz not null default now()
);

comment on table public.shopify_shipments is 'Données de livraison Shopify associées à chaque vente e-commerce.';
comment on column public.shopify_shipments.shopify_order_id is 'Identifiant natif Shopify de la commande.';
comment on column public.shopify_shipments.shipping_address is 'Adresse de livraison complète telle que reçue de Shopify.';
comment on column public.shopify_shipments.shipping_lines is 'Lignes d''expédition (transporteur, montant, etc.).';
comment on column public.shopify_shipments.shipping_fee is 'Montant total des frais de livraison (en devise de la boutique).';
comment on column public.shopify_shipments.shipping_zone is 'Zone de livraison Shopify (intitulé du tarif ou code de zone).';
comment on column public.shopify_shipments.shipping_postal_code is 'Code postal de livraison (normalisé) associé à la commande Shopify.';
comment on column public.shopify_shipments.fulfillments is 'Historique des fulfillments Shopify.';
comment on column public.shopify_shipments.tracking_numbers is 'Liste des numéros de suivi connus.';
comment on column public.shopify_shipments.raw_order is 'Commande brute Shopify (JSON complet) pour analyses ultérieures.';

create index shopify_shipments_order_id_idx on public.shopify_shipments (shopify_order_id);
create index shopify_shipments_delivery_status_idx on public.shopify_shipments (delivery_status);

-- ============================================================================
-- CASH REGISTER TABLE
-- ============================================================================
create table public.cash_register (
  id uuid primary key default gen_random_uuid(),
  depot_id text not null,
  opening_balance numeric(14,2) not null default 0,
  closing_balance numeric(14,2),
  expected_balance numeric(14,2),
  actual_balance numeric(14,2),
  difference numeric(14,2),
  status text not null default 'open',
  opened_at timestamptz not null default now(),
  opened_by text,
  closed_at timestamptz,
  closed_by text,
  notes text,
  constraint cash_register_depot_id_check check (depot_id in ('sabaya', 'charifa')),
  constraint cash_register_status_check check (status in ('open', 'closed'))
);

comment on table public.cash_register is 'Caisses virtuelles pour Sabaya et Charifa Beauty';
comment on column public.cash_register.depot_id is 'Dépôt de la caisse (sabaya ou charifa uniquement)';
comment on column public.cash_register.opening_balance is 'Solde d''ouverture de la caisse';
comment on column public.cash_register.expected_balance is 'Solde attendu calculé (ouverture + encaissements - sorties)';
comment on column public.cash_register.actual_balance is 'Solde réel compté à la fermeture';
comment on column public.cash_register.difference is 'Écart entre solde attendu et réel';

create index cash_register_depot_id_idx on public.cash_register (depot_id);
create index cash_register_status_idx on public.cash_register (status);
create index cash_register_opened_at_idx on public.cash_register (opened_at desc);

-- ============================================================================
-- CASH MOVEMENTS TABLE
-- ============================================================================
create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  cash_register_id uuid not null references public.cash_register(id) on delete cascade,
  type text not null,
  amount numeric(14,2) not null,
  description text,
  reference_id uuid,
  created_at timestamptz not null default now(),
  created_by text,
  constraint cash_movements_type_check check (type in ('in', 'out', 'sale'))
);

comment on table public.cash_movements is 'Mouvements de caisse (entrées, sorties, ventes)';
comment on column public.cash_movements.type is 'Type de mouvement: in (entrée), out (sortie), sale (vente)';
comment on column public.cash_movements.reference_id is 'Référence vers sale_id si type=sale';

create index cash_movements_cash_register_id_idx on public.cash_movements (cash_register_id);
create index cash_movements_type_idx on public.cash_movements (type);
create index cash_movements_created_at_idx on public.cash_movements (created_at desc);

-- ============================================================================
-- FUNCTIONS & TRIGGERS
-- ============================================================================

-- Function to generate sale number
create or replace function public.generate_sale_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  prefix text;
  counter int;
  new_number text;
begin
  -- Prefix based on depot
  prefix := case new.depot_id
    when 'sabaya' then 'SAB'
    when 'charifa' then 'CHB'
    when 'consignations' then 'CSG'
    when 'shopifyCasa' then 'SHC'
    when 'shopifyTetouan' then 'SHT'
    else 'SAL'
  end;

  -- Get counter for today
  select count(*) + 1 into counter
  from public.sales
  where depot_id = new.depot_id
    and date_trunc('day', sale_date) = date_trunc('day', new.sale_date);

  -- Generate number: PREFIX-YYYYMMDD-NNN
  new_number := prefix || '-' || to_char(new.sale_date, 'YYYYMMDD') || '-' || lpad(counter::text, 3, '0');

  new.sale_number := new_number;
  return new;
end;
$$;

-- Function to update updated_at timestamp
create or replace function public.update_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Function to decrement stock for a given product and depot
create or replace function public.decrement_inventory_stock(
  p_product_id uuid,
  p_depot_id text,
  p_quantity numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_stock jsonb;
  v_depot_qty numeric;
begin
  if p_product_id is null or p_depot_id is null then
    return;
  end if;

  if coalesce(p_quantity, 0) = 0 then
    return;
  end if;

  select depot_quantities
    into v_current_stock
  from public.inventory_stock
  where product_id = p_product_id;

  if v_current_stock is null then
    return;
  end if;

  v_depot_qty := coalesce((v_current_stock ->> p_depot_id)::numeric, 0);
  v_depot_qty := v_depot_qty - coalesce(p_quantity, 0);

  v_current_stock := jsonb_set(
    coalesce(v_current_stock, '{}'::jsonb),
    array[p_depot_id],
    to_jsonb(v_depot_qty)
  );

  update public.inventory_stock
  set
    depot_quantities = v_current_stock,
    total_quantity = (
      select sum((value)::numeric)
      from jsonb_each_text(v_current_stock)
    ),
    updated_at = now()
  where product_id = p_product_id;

  return;
end;
$$;

-- Function to sync stock on sale
create or replace function public.sync_stock_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_depot_id text;
  v_table_exists boolean;
  v_line_quantity numeric;
  v_pack_items jsonb;
  v_item record;
  v_component_product uuid;
  v_component_qty numeric;
  v_component_text text;
begin
  -- Check if inventory_stock table exists
  select exists (
    select from information_schema.tables
    where table_schema = 'public'
    and table_name = 'inventory_stock'
  ) into v_table_exists;

  -- If table doesn't exist, skip stock sync
  if not v_table_exists then
    return new;
  end if;

  -- Get depot_id from sale
  select depot_id into v_sale_depot_id
  from public.sales
  where id = new.sale_id;

  if v_sale_depot_id is null then
    return new;
  end if;

  v_line_quantity := coalesce(new.quantity, 0);
  if v_line_quantity = 0 then
    return new;
  end if;

  if new.product_id is not null then
    perform public.decrement_inventory_stock(new.product_id, v_sale_depot_id, v_line_quantity);
    return new;
  end if;

  if new.pack_id is not null then
    select items
      into v_pack_items
    from public.packs
    where id = new.pack_id;

    if v_pack_items is null then
      return new;
    end if;

    for v_item in
      select jsonb_array_elements(v_pack_items) as item
    loop
      v_component_text := coalesce(
        v_item.item ->> 'productId',
        v_item.item ->> 'product_id',
        v_item.item ->> 'id',
        v_item.item ->> 'product'
      );

      if v_component_text is null then
        continue;
      end if;

      begin
        v_component_product := v_component_text::uuid;
      exception
        when others then
          continue;
      end;

      v_component_qty := coalesce(nullif(v_item.item ->> 'quantity', '')::numeric, 1);
      if v_component_qty <= 0 then
        v_component_qty := 1;
      end if;

      perform public.decrement_inventory_stock(
        v_component_product,
        v_sale_depot_id,
        v_line_quantity * v_component_qty
      );
    end loop;

    return new;
  end if;

  return new;
end;
$$;

-- Function to create cash movement on sale
create or replace function public.create_cash_movement_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_open_register_id uuid;
  v_depot_id text;
begin
  -- Get depot from sale
  select depot_id into v_depot_id
  from public.sales
  where id = new.id;

  -- Only for depots with cash register
  if v_depot_id not in ('sabaya', 'charifa') then
    return new;
  end if;

  -- Find open cash register for this depot
  select id into v_open_register_id
  from public.cash_register
  where depot_id = v_depot_id
    and status = 'open'
  order by opened_at desc
  limit 1;

  -- If no open register, skip
  if v_open_register_id is null then
    return new;
  end if;

  -- Create cash movement for sale
  insert into public.cash_movements (
    cash_register_id,
    type,
    amount,
    description,
    reference_id
  ) values (
    v_open_register_id,
    'sale',
    new.total_amount,
    'Vente ' || new.sale_number,
    new.id
  );

  return new;
end;
$$;

-- Triggers
create trigger trg_sales_generate_number
  before insert on public.sales
  for each row execute function public.generate_sale_number();

create trigger trg_sales_updated_at
  before update on public.sales
  for each row execute function public.update_updated_at();

create trigger trg_sale_lines_stock
  after insert on public.sale_lines
  for each row execute function public.sync_stock_on_sale();

create trigger trg_sales_cash_movement
  after insert on public.sales
  for each row execute function public.create_cash_movement_on_sale();

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================

alter table public.sales enable row level security;
alter table public.sale_lines enable row level security;
alter table public.cash_register enable row level security;
alter table public.cash_movements enable row level security;
alter table public.shopify_shipments enable row level security;

-- Policies for sales (authenticated clients only)
create policy "sales_authenticated_all" on public.sales for all using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "sale_lines_authenticated_all" on public.sale_lines for all using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "cash_register_authenticated_all" on public.cash_register for all using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "cash_movements_authenticated_all" on public.cash_movements for all using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "shopify_shipments_authenticated_all" on public.shopify_shipments for all using (auth.uid() is not null) with check (auth.uid() is not null);
