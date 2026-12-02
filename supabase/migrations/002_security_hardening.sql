-- Ceylon Oil Mill POS & Operations — Security Hardening Migration (002)
-- Implements:
--   1. 4-Role RBAC ('Admin', 'Manager', 'Cashier', 'Staff') & RLS across ALL tables
--   2. Server-side rate limiting state & check_rate_limit() RPC
--   3. Hardened post_sale_atomic() with search_path pinning, auth/role verification, & input validation
--   4. Additional idempotency (client_txn_id) & string-length constraints

-- 1. Expand roles check on profiles to support all 4 RBAC tiers
alter table profiles
  drop constraint if exists profiles_role_check;

alter table profiles
  add constraint profiles_role_check
  check (role in ('Admin', 'Manager', 'Cashier', 'Staff'));

-- Helper: look up the authenticated user's authoritative role safely
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

-- 2. Add client_txn_id idempotency column to remaining critical financial tables
alter table if exists expenses add column if not exists client_txn_id text unique;
alter table if exists payroll_records add column if not exists client_txn_id text unique;
alter table if exists sale_returns add column if not exists client_txn_id text unique;
alter table if exists cash_register_entries add column if not exists client_txn_id text unique;

-- Add server-side input length constraints
alter table if exists sales_bills
  drop constraint if exists sales_bills_customer_label_len;
alter table if exists sales_bills
  add constraint sales_bills_customer_label_len check (char_length(customer_label) <= 60);

alter table if exists audit_logs
  drop constraint if exists audit_logs_detail_len;
alter table if exists audit_logs
  add constraint audit_logs_detail_len check (char_length(detail) <= 500);

-- 3. Server-Side Rate Limiting Table & Atomic Check Function
create table if not exists rate_limit_buckets (
  bucket_key text primary key,
  window_start timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0)
);

alter table rate_limit_buckets enable row level security;
-- No direct client policies on rate_limit_buckets: only accessible via security definer RPC / service role Edge Function

create or replace function public.check_rate_limit(
  p_bucket_key text,
  p_max_attempts integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_row record;
begin
  if p_bucket_key is null or char_length(trim(p_bucket_key)) = 0 then
    return false;
  end if;
  if p_max_attempts <= 0 or p_window_seconds <= 0 then
    return false;
  end if;

  insert into public.rate_limit_buckets (bucket_key, window_start, attempt_count)
  values (p_bucket_key, v_now, 0)
  on conflict (bucket_key) do nothing;

  select * into v_row
  from public.rate_limit_buckets
  where bucket_key = p_bucket_key
  for update;

  if v_now - v_row.window_start >= make_interval(secs => p_window_seconds) then
    update public.rate_limit_buckets
      set window_start = v_now, attempt_count = 1
      where bucket_key = p_bucket_key;
    return true;
  end if;

  if v_row.attempt_count >= p_max_attempts then
    return false;
  end if;

  update public.rate_limit_buckets
    set attempt_count = attempt_count + 1
    where bucket_key = p_bucket_key;
  return true;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

-- 4. Enable Row Level Security on EVERY operational table
alter table profiles enable row level security;
alter table purchase_rate_history enable row level security;
alter table price_history enable row level security;
alter table oil_tank_state enable row level security;
alter table suppliers enable row level security;
alter table production_batches enable row level security;
alter table stock_ledger enable row level security;
alter table sale_line_items enable row level security;
alter table sale_returns enable row level security;
alter table expenses enable row level security;
alter table payroll_records enable row level security;
alter table cash_register_entries enable row level security;

-- 5. Least-Privilege RLS Policies
-- Profiles: users read own profile; Admin reads/manages all
drop policy if exists profiles_select_own_or_admin on profiles;
create policy profiles_select_own_or_admin on profiles
  for select to authenticated
  using (id = auth.uid() or public.current_user_role() = 'Admin');

drop policy if exists profiles_admin_write on profiles;
create policy profiles_admin_write on profiles
  for all to authenticated
  using (public.current_user_role() = 'Admin')
  with check (public.current_user_role() = 'Admin');

-- Inventory & Master Data: all authenticated staff can read; Admin/Manager update rates & SKUs
drop policy if exists raw_materials_read_auth on raw_materials;
create policy raw_materials_read_auth on raw_materials
  for select to authenticated using (true);

drop policy if exists raw_materials_manage_priv on raw_materials;
create policy raw_materials_manage_priv on raw_materials
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'))
  with check (public.current_user_role() in ('Admin', 'Manager'));

drop policy if exists bottle_products_read_auth on bottle_products;
create policy bottle_products_read_auth on bottle_products
  for select to authenticated using (true);

drop policy if exists bottle_products_manage_priv on bottle_products;
create policy bottle_products_manage_priv on bottle_products
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'))
  with check (public.current_user_role() in ('Admin', 'Manager'));

drop policy if exists oil_tank_read_auth on oil_tank_state;
create policy oil_tank_read_auth on oil_tank_state
  for select to authenticated using (true);

drop policy if exists oil_tank_write_ops on oil_tank_state;
create policy oil_tank_write_ops on oil_tank_state
  for update to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Staff'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Staff'));

-- Price / Rate History: Admin & Manager read/insert; append-only (no update/delete)
drop policy if exists rate_history_read_priv on purchase_rate_history;
create policy rate_history_read_priv on purchase_rate_history
  for select to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

drop policy if exists rate_history_insert_priv on purchase_rate_history;
create policy rate_history_insert_priv on purchase_rate_history
  for insert to authenticated
  with check (public.current_user_role() in ('Admin', 'Manager'));

drop policy if exists price_history_read_auth on price_history;
create policy price_history_read_auth on price_history
  for select to authenticated using (true);

drop policy if exists price_history_insert_priv on price_history;
create policy price_history_insert_priv on price_history
  for insert to authenticated
  with check (public.current_user_role() in ('Admin', 'Manager'));

-- Suppliers: Admin, Manager, Cashier read; Admin/Manager write
drop policy if exists suppliers_read_pos on suppliers;
create policy suppliers_read_pos on suppliers
  for select to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

drop policy if exists suppliers_write_priv on suppliers;
create policy suppliers_write_priv on suppliers
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'))
  with check (public.current_user_role() in ('Admin', 'Manager'));

-- Sales & Returns: Admin, Manager, Cashier
drop policy if exists sales_bills_pos on sales_bills;
create policy sales_bills_pos on sales_bills
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

drop policy if exists sale_line_items_pos on sale_line_items;
create policy sale_line_items_pos on sale_line_items
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

drop policy if exists sale_returns_pos on sale_returns;
create policy sale_returns_pos on sale_returns
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

-- Purchases: Admin, Manager, Cashier
drop policy if exists purchase_bills_pos on purchase_bills;
create policy purchase_bills_pos on purchase_bills
  for select to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

drop policy if exists purchase_bills_insert_pos on purchase_bills;
create policy purchase_bills_insert_pos on purchase_bills
  for insert to authenticated
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

-- Production & Stock Ledger: Admin, Manager, Staff (+ Cashier can read stock ledger)
drop policy if exists production_batches_ops on production_batches;
create policy production_batches_ops on production_batches
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Staff'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Staff'));

drop policy if exists stock_ledger_read_auth on stock_ledger;
create policy stock_ledger_read_auth on stock_ledger
  for select to authenticated using (true);

drop policy if exists stock_ledger_insert_ops on stock_ledger;
create policy stock_ledger_insert_ops on stock_ledger
  for insert to authenticated
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier', 'Staff'));

-- Financial Tables (Expenses, Payroll): Admin & Manager only
drop policy if exists expenses_fin_priv on expenses;
create policy expenses_fin_priv on expenses
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'))
  with check (public.current_user_role() in ('Admin', 'Manager'));

drop policy if exists payroll_fin_priv on payroll_records;
create policy payroll_fin_priv on payroll_records
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'))
  with check (public.current_user_role() in ('Admin', 'Manager'));

-- Cash Register: Admin, Manager, Cashier
drop policy if exists cash_register_pos on cash_register_entries;
create policy cash_register_pos on cash_register_entries
  for all to authenticated
  using (public.current_user_role() in ('Admin', 'Manager', 'Cashier'))
  with check (public.current_user_role() in ('Admin', 'Manager', 'Cashier'));

-- Audit Logs: immutable append-only from authenticated session; only Admin & Manager can read
drop policy if exists audit_logs_read_priv on audit_logs;
create policy audit_logs_read_priv on audit_logs
  for select to authenticated
  using (public.current_user_role() in ('Admin', 'Manager'));

drop policy if exists audit_logs_insert_auth on audit_logs;
create policy audit_logs_insert_auth on audit_logs
  for insert to authenticated
  with check (auth.uid() is not null);

-- 6. Harden post_sale_atomic() RPC (pin search_path, verify auth + role + server-side rate limit + input bounds)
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
set search_path = public
as $$
declare
  v_role text;
  v_sale_id uuid;
  v_item jsonb;
  v_product record;
  v_qty integer;
  v_total_bottles integer := 0;
  v_total_liters numeric(12,2) := 0;
  v_total_amount integer := 0;
  v_total_cogs integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_role := public.current_user_role();
  if v_role is null or v_role not in ('Admin', 'Manager', 'Cashier') then
    raise exception 'Unauthorized role % for POS checkout', coalesce(v_role, 'unknown');
  end if;

  if not public.check_rate_limit('pos_sale:' || auth.uid()::text, 30, 60) then
    raise exception 'Rate limit exceeded for POS checkout';
  end if;

  if p_client_txn_id is null or char_length(trim(p_client_txn_id)) < 4 then
    raise exception 'Valid client_txn_id is required';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Bill must contain at least one item';
  end if;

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
    p_client_txn_id,
    left(trim(p_bill_number), 32),
    left(coalesce(nullif(trim(p_customer_label), ''), 'Walk-in'), 60),
    1, 0.01, 0, 0,
    p_payment_method,
    left(trim(p_cashier_name), 60)
  ) returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty is null or v_qty <= 0 or v_qty > 10000 then
      raise exception 'Invalid bottle quantity %', v_qty;
    end if;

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
  values ('finished_goods_sale', p_bill_number, -v_total_liters, -v_total_bottles, 'Completed POS sale', left(trim(p_cashier_name), 60));

  if p_payment_method = 'Cash' then
    insert into cash_register_entries (client_txn_id, entry_type, source, description, amount_lkr, user_name)
    values (p_client_txn_id || ':cash', 'inflow', 'Cash Sale', p_bill_number, v_total_amount, left(trim(p_cashier_name), 60));
  end if;

  return v_sale_id;
end;
$$;
