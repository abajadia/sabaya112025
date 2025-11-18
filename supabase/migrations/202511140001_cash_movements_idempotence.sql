begin;

-- Remove duplicate sale movements (keep earliest per sale)
with ranked as (
  select ctid, row_number() over (
    partition by reference_id
    order by created_at asc, ctid asc
  ) as rn
  from public.cash_movements
  where type = 'sale'
    and reference_id is not null
)
delete from public.cash_movements
where ctid in (select ctid from ranked where rn > 1);

-- Prevent future duplicates
create unique index if not exists cash_movements_sale_reference_idx
  on public.cash_movements (reference_id)
  where type = 'sale' and reference_id is not null;

-- Refresh trigger logic with idempotence guard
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
  select depot_id into v_depot_id
  from public.sales
  where id = new.id;

  if v_depot_id not in ('sabaya', 'charifa') then
    return new;
  end if;

  select id into v_open_register_id
  from public.cash_register
  where depot_id = v_depot_id
    and status = 'open'
  order by opened_at desc
  limit 1;

  if v_open_register_id is null then
    return new;
  end if;

  if exists (
    select 1
    from public.cash_movements
    where reference_id = new.id
      and type = 'sale'
  ) then
    return new;
  end if;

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

commit;
