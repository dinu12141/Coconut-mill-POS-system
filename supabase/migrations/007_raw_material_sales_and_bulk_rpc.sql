-- Ceylon Oil Mill POS & Operations — Bulk Oil Bottle Billing & Raw Material Sales (007)

-- 1. Raw Material Sales Table (Amu pol / DC coconut / Koppara sales)
create table if not exists public.raw_material_sales (
  id uuid primary key default gen_random_uuid(),
  client_txn_id text unique,
  bill_number text not null unique,
  material_id text not null references public.raw_materials(id),
  material_name text not null,
  qty_kg numeric(12,3) not null check (qty_kg > 0),
  rate_per_kg numeric(12,2) not null check (rate_per_kg > 0),
  total_amount_lkr integer not null check (total_amount_lkr > 0),
  cogs_lkr integer not null default 0 check (cogs_lkr >= 0),
  buyer_label text not null default 'Walk-in Buyer' check (char_length(buyer_label) <= 60),
  payment_method text not null check (payment_method in ('Cash', 'Card', 'Bank Transfer')),
  note text,
  status text not null default 'Completed' check (status in ('Completed', 'Cancelled')),
  cancelled_at timestamptz,
  cancelled_by text,
  cancellation_reason text,
  recorded_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_raw_material_sales_created_at on public.raw_material_sales (created_at desc);
create index if not exists idx_raw_material_sales_material_id on public.raw_material_sales (material_id);

alter table public.raw_material_sales enable row level security;

create policy raw_material_sales_pos on public.raw_material_sales
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

grant select, insert, update, delete on table public.raw_material_sales to authenticated;

-- 2. Update post_sale_atomic() to deduct sold bottle liters directly from oil_tank_state.bulk_oil_l
create or replace function public.post_sale_atomic(
  p_client_txn_id text,
  p_bill_number text,
  p_customer_label text,
  p_payment_method text,
  p_cashier_name text,
  p_items jsonb,
  p_discount_lkr integer default 0
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_sale_id uuid;
  v_tank record;
  v_item jsonb;
  v_product record;
  v_qty integer;
  v_total_bottles integer := 0;
  v_total_liters numeric(12,2) := 0;
  v_subtotal integer := 0;
  v_discount integer := coalesce(p_discount_lkr, 0);
  v_total_amount integer := 0;
  v_total_cogs integer := 0;
  v_unit_cost integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_role := public.current_user_role();
  if v_role is null or v_role not in ('Admin', 'Manager', 'Cashier') then
    raise exception 'Unauthorized role % for POS checkout', coalesce(v_role, 'unknown');
  end if;

  if v_discount < 0 then
    raise exception 'Discount cannot be negative';
  end if;

  if p_client_txn_id is null or char_length(trim(p_client_txn_id)) < 4 then
    raise exception 'Valid client_txn_id is required';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Bill must contain at least one item';
  end if;

  select id into v_sale_id from public.sales_bills where client_txn_id = p_client_txn_id;
  if v_sale_id is not null then
    return v_sale_id;
  end if;

  select * into v_tank from public.oil_tank_state where id = 1 for update;
  if not found then
    raise exception 'Bulk oil tank state not initialized';
  end if;

  insert into public.sales_bills (
    client_txn_id, bill_number, customer_label,
    total_bottles, total_liters, subtotal_lkr, discount_lkr, total_amount_lkr, total_cogs_lkr,
    payment_method, cashier_name
  ) values (
    p_client_txn_id,
    left(trim(p_bill_number), 32),
    left(coalesce(nullif(trim(p_customer_label), ''), 'Walk-in'), 60),
    1, 0.01, 0, v_discount, 0, 0,
    p_payment_method,
    left(trim(p_cashier_name), 60)
  ) returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty is null or v_qty <= 0 or v_qty > 10000 then
      raise exception 'Invalid bottle quantity %', v_qty;
    end if;

    select * into v_product from public.bottle_products where id = (v_item->>'product_id');
    if not found then
      raise exception 'Product not found';
    end if;

    v_unit_cost := case
      when v_tank.bulk_cost_per_liter_lkr > 0 then round(v_product.liters_per_bottle * v_tank.bulk_cost_per_liter_lkr)::integer
      else v_product.cost_per_bottle_lkr
    end;

    insert into public.sale_line_items (sale_id, product_id, qty, unit_price_lkr, unit_cost_lkr)
    values (v_sale_id, v_product.id, v_qty, v_product.price_lkr, v_unit_cost);

    v_total_bottles := v_total_bottles + v_qty;
    v_total_liters := v_total_liters + (v_qty * v_product.liters_per_bottle);
    v_subtotal := v_subtotal + (v_qty * v_product.price_lkr);
    v_total_cogs := v_total_cogs + (v_qty * v_unit_cost);
  end loop;

  if v_total_liters > v_tank.bulk_oil_l then
    raise exception 'Insufficient bulk oil stock: requires % L, available % L', v_total_liters, v_tank.bulk_oil_l;
  end if;

  if v_discount > v_subtotal then
    raise exception 'Discount % exceeds subtotal %', v_discount, v_subtotal;
  end if;

  v_total_amount := v_subtotal - v_discount;

  update public.oil_tank_state
    set bulk_oil_l = bulk_oil_l - v_total_liters,
        updated_at = now()
    where id = 1;

  update public.sales_bills
    set total_bottles = v_total_bottles,
        total_liters = v_total_liters,
        subtotal_lkr = v_subtotal,
        discount_lkr = v_discount,
        total_amount_lkr = v_total_amount,
        total_cogs_lkr = v_total_cogs
    where id = v_sale_id;

  insert into public.stock_ledger (movement_type, description, bulk_delta_l, packed_delta_l, bottles_delta, reason, user_name)
  values ('finished_goods_sale', p_bill_number, -v_total_liters, 0, -v_total_bottles, 'Completed POS bottle sale (deducted from bulk)', left(trim(p_cashier_name), 60));

  if p_payment_method = 'Cash' and v_total_amount > 0 then
    insert into public.cash_register_entries (client_txn_id, entry_type, source, description, amount_lkr, user_name)
    values (p_client_txn_id || ':cash', 'inflow', 'Cash Sale', p_bill_number, v_total_amount, left(trim(p_cashier_name), 60));
  end if;

  insert into public.audit_logs (action, txn_id, txn_type, detail, updated_values, user_name, role)
  values (
    'SALE_COMPLETED',
    v_sale_id::text,
    'SALE',
    format('%s posted Rs. %s', p_bill_number, v_total_amount),
    jsonb_build_object('subtotal', v_subtotal, 'discount', v_discount, 'total', v_total_amount, 'liters_deducted', v_total_liters),
    left(trim(p_cashier_name), 60),
    v_role
  );

  return v_sale_id;
end;
$$;
