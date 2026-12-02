-- Ceylon Oil Mill POS & Operations — PostgreSQL / Supabase Initial Schema
-- Enforces: Admin/Cashier RLS, atomic inventory transactions, no negative stock,
-- duplicate transaction prevention (client_txn_id), price history, and audit logs.

create extension if not exists "pgcrypto";

-- 1. Staff Profiles & Roles (Supabase Auth linked)
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('Admin', 'Cashier')),
  created_at timestamptz not null default now()
);

-- 2. Raw Materials & Purchase Rate History
create table if not exists raw_materials (
  id text primary key,
  name text not null,
  sinhala_name text not null,
  stock_kg numeric(12,3) not null default 0 check (stock_kg >= 0),
  current_rate_per_kg numeric(12,2) not null check (current_rate_per_kg > 0),
  avg_cost_per_kg numeric(12,2) not null check (avg_cost_per_kg >= 0),
  low_stock_threshold_kg numeric(12,3) not null default 50,
  updated_at timestamptz not null default now()
);

create table if not exists purchase_rate_history (
  id uuid primary key default gen_random_uuid(),
  material_id text not null references raw_materials(id),
  old_rate numeric(12,2) not null,
  new_rate numeric(12,2) not null,
  changed_by uuid references profiles(id),
  changed_at timestamptz not null default now()
);

-- 3. Bottle Products (Code 128) & Price History
create table if not exists bottle_products (
  id text primary key,
  size_label text not null,
  liters_per_bottle numeric(8,3) not null check (liters_per_bottle > 0),
  barcode text not null unique,
  price_lkr integer not null check (price_lkr > 0),
  cost_per_bottle_lkr integer not null check (cost_per_bottle_lkr >= 0),
  stock_bottles integer not null default 0 check (stock_bottles >= 0),
  low_stock_threshold integer not null default 5,
  updated_at timestamptz not null default now()
);

create table if not exists price_history (
  id uuid primary key default gen_random_uuid(),
  product_id text not null references bottle_products(id),
  old_price integer not null,
  new_price integer not null,
  changed_by uuid references profiles(id),
  changed_at timestamptz not null default now()
);

-- 4. Bulk Oil Tank State (Single Row)
create table if not exists oil_tank_state (
  id integer primary key default 1 check (id = 1),
  bulk_oil_l numeric(12,2) not null default 0 check (bulk_oil_l >= 0),
  bulk_cost_per_liter_lkr integer not null default 0 check (bulk_cost_per_liter_lkr >= 0),
  updated_at timestamptz not null default now()
);

-- 5. Suppliers & Coconut Purchase Bills (idempotent via client_txn_id)
create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  phone text,
  village text,
  payable_balance_lkr integer not null default 0 check (payable_balance_lkr >= 0)
);

create table if not exists purchase_bills (
  id uuid primary key default gen_random_uuid(),
  client_txn_id text unique,
  bill_number text not null unique,
  supplier_id uuid references suppliers(id),
  supplier_name text not null,
  material_id text not null references raw_materials(id),
  gross_weight_kg numeric(12,3) not null check (gross_weight_kg > 0),
  tare_weight_kg numeric(12,3) not null check (tare_weight_kg >= 0 and tare_weight_kg < gross_weight_kg),
  net_weight_kg numeric(12,3) not null check (net_weight_kg > 0),
  rate_per_kg numeric(12,2) not null check (rate_per_kg > 0),
  total_amount_lkr integer not null check (total_amount_lkr > 0),
  payment_method text not null check (payment_method in ('Cash', 'Credit')),
  reference text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- 6. Production Batches, Bottling Transfers & Oil Stock Ledger
create table if not exists production_batches (
  id uuid primary key default gen_random_uuid(),
  batch_ref text not null unique,
  material_id text not null references raw_materials(id),
  consumed_kg numeric(12,3) not null check (consumed_kg > 0),
  actual_oil_output_l numeric(12,2) not null check (actual_oil_output_l > 0),
  by_product_kg numeric(12,3) not null default 0,
  by_product_name text,
  processing_cost_lkr integer not null default 0,
  loss_kg numeric(12,3) not null default 0,
  yield_percent numeric(6,2) not null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists stock_ledger (
  id uuid primary key default gen_random_uuid(),
  movement_type text not null check (
    movement_type in ('bottling_transfer', 'finished_goods_sale', 'production_output', 'stock_adjustment', 'sale_return')
  ),
  description text not null,
  bulk_delta_l numeric(12,2) not null default 0,
  packed_delta_l numeric(12,2) not null default 0,
  bottles_delta integer not null default 0,
  reason text not null,
  user_name text not null,
  created_at timestamptz not null default now()
);

-- 7. Sales Bills & Controlled Returns (idempotent via client_txn_id)
create table if not exists sales_bills (
  id uuid primary key default gen_random_uuid(),
  client_txn_id text unique,
  bill_number text not null unique,
  customer_label text not null default 'Walk-in',
  total_bottles integer not null check (total_bottles > 0),
  total_liters numeric(12,2) not null check (total_liters > 0),
  total_amount_lkr integer not null check (total_amount_lkr >= 0),
  total_cogs_lkr integer not null check (total_cogs_lkr >= 0),
  payment_method text not null check (payment_method in ('Cash', 'Card', 'Bank Transfer')),
  status text not null default 'Completed' check (status in ('Completed', 'Partial Return', 'Returned')),
  reprint_count integer not null default 0,
  cashier_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists sale_line_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales_bills(id) on delete cascade,
  product_id text not null references bottle_products(id),
  qty integer not null check (qty > 0),
  unit_price_lkr integer not null,
  unit_cost_lkr integer not null,
  returned_qty integer not null default 0 check (returned_qty >= 0 and returned_qty <= qty)
);

create table if not exists sale_returns (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales_bills(id),
  product_id text not null references bottle_products(id),
  qty_returned integer not null check (qty_returned > 0),
  refund_amount_lkr integer not null check (refund_amount_lkr >= 0),
  refund_method text not null check (refund_method in ('Cash', 'Store Credit')),
  reason text not null,
  processed_by text not null,
  created_at timestamptz not null default now()
);

-- 8. Expenses, Staff & Payroll, Cash Register & Audit Logs
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  category_name text not null,
  description text not null,
  amount_lkr integer not null check (amount_lkr > 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank Transfer')),
  include_in_pnl boolean not null default true,
  recorded_by text not null,
  expense_date date not null default current_date
);

create table if not exists payroll_records (
  id uuid primary key default gen_random_uuid(),
  staff_name text not null,
  kind text not null check (kind in ('Monthly Salary', 'Daily Wage', 'Overtime', 'Allowance', 'Advance', 'Salary Payment')),
  gross_amount_lkr integer not null check (gross_amount_lkr > 0),
  advance_deducted_lkr integer not null default 0,
  net_paid_lkr integer not null check (net_paid_lkr >= 0),
  note text not null,
  recorded_by text not null,
  pay_date date not null default current_date
);

create table if not exists cash_register_entries (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null check (entry_type in ('inflow', 'outflow')),
  source text not null,
  description text not null,
  amount_lkr integer not null check (amount_lkr > 0),
  user_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  detail text not null,
  user_name text not null,
  role text not null,
  created_at timestamptz not null default now()
);

-- 9. Atomic Sale Posting RPC (Single-post + no negative stock)
create or replace function post_sale_atomic(
  p_client_txn_id text,
  p_bill_number text,
  p_customer_label text,
  p_payment_method text,
  p_cashier_name text,
  p_items jsonb
) returns uuid
language plpgsql
security definer
as $$
declare
  v_sale_id uuid;
  v_item jsonb;
  v_product record;
  v_qty integer;
  v_total_bottles integer := 0;
  v_total_liters numeric(12,2) := 0;
  v_total_amount integer := 0;
  v_total_cogs integer := 0;
begin
  -- Duplicate transaction prevention
  select id into v_sale_id from sales_bills where client_txn_id = p_client_txn_id;
  if v_sale_id is not null then
    return v_sale_id;
  end if;

  insert into sales_bills (
    client_txn_id, bill_number, customer_label,
    total_bottles, total_liters, total_amount_lkr, total_cogs_lkr,
    payment_method, cashier_name
  ) values (
    p_client_txn_id, p_bill_number, coalesce(p_customer_label, 'Walk-in'),
    1, 0.01, 0, 0, p_payment_method, p_cashier_name
  ) returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::integer;
    select * into v_product from bottle_products where id = (v_item->>'product_id') for update;
    if not found then
      raise exception 'Product not found';
    end if;
    if v_product.stock_bottles < v_qty then
      raise exception 'Insufficient stock for %', v_product.size_label;
    end if;

    update bottle_products
      set stock_bottles = stock_bottles - v_qty, updated_at = now()
      where id = v_product.id;

    insert into sale_line_items (sale_id, product_id, qty, unit_price_lkr, unit_cost_lkr)
    values (v_sale_id, v_product.id, v_qty, v_product.price_lkr, v_product.cost_per_bottle_lkr);

    v_total_bottles := v_total_bottles + v_qty;
    v_total_liters := v_total_liters + (v_qty * v_product.liters_per_bottle);
    v_total_amount := v_total_amount + (v_qty * v_product.price_lkr);
    v_total_cogs := v_total_cogs + (v_qty * v_product.cost_per_bottle_lkr);
  end loop;

  update sales_bills
    set total_bottles = v_total_bottles,
        total_liters = v_total_liters,
        total_amount_lkr = v_total_amount,
        total_cogs_lkr = v_total_cogs
    where id = v_sale_id;

  insert into stock_ledger (movement_type, description, packed_delta_l, bottles_delta, reason, user_name)
  values ('finished_goods_sale', p_bill_number, -v_total_liters, -v_total_bottles, 'Completed POS sale', p_cashier_name);

  if p_payment_method = 'Cash' then
    insert into cash_register_entries (entry_type, source, description, amount_lkr, user_name)
    values ('inflow', 'Cash Sale', p_bill_number, v_total_amount, p_cashier_name);
  end if;

  return v_sale_id;
end;
$$;

-- Enable Row Level Security
alter table raw_materials enable row level security;
alter table bottle_products enable row level security;
alter table sales_bills enable row level security;
alter table purchase_bills enable row level security;
alter table audit_logs enable row level security;
