-- Ceylon Oil Mill POS & Operations — Data Integrity & Atomic RPC Migration (003)
-- Implements:
--   1. Discounts, subtotal, refund tracking, and safe bill cancellations (Sales & Purchases)
--   2. Structured immutable Audit Log columns (txn_id, txn_type, previous_values, updated_values, reason)
--   3. Atomic PostgreSQL transactional RPCs with row-level FOR UPDATE locking and automatic rollback

-- 1. Extend stock_ledger movement types for sale cancellations
alter table stock_ledger
  drop constraint if exists stock_ledger_movement_type_check;
alter table stock_ledger
  add constraint stock_ledger_movement_type_check check (
    movement_type in (
      'bottling_transfer',
      'finished_goods_sale',
      'production_output',
      'stock_adjustment',
      'sale_return',
      'sale_cancellation'
    )
  );

-- 2. Extend sales_bills & purchase_bills for discounts and non-destructive cancellation tracking
alter table sales_bills
  add column if not exists subtotal_lkr integer not null default 0 check (subtotal_lkr >= 0),
  add column if not exists discount_lkr integer not null default 0 check (discount_lkr >= 0),
  add column if not exists total_refunded_lkr integer not null default 0 check (total_refunded_lkr >= 0),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by text,
  add column if not exists cancellation_reason text;

alter table sales_bills
  drop constraint if exists sales_bills_status_check;
alter table sales_bills
  add constraint sales_bills_status_check check (
    status in ('Completed', 'Partial Return', 'Returned', 'Cancelled')
  );

alter table purchase_bills
  add column if not exists status text not null default 'Completed' check (status in ('Completed', 'Cancelled')),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by text,
  add column if not exists cancellation_reason text;

-- 3. Structured immutable audit trail columns (prevents silent edits via trigger)
alter table audit_logs
  add column if not exists txn_id text,
  add column if not exists txn_type text,
  add column if not exists previous_values jsonb,
  add column if not exists updated_values jsonb,
  add column if not exists reason text;

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Audit logs are immutable and cannot be updated or deleted';
end;
$$;

drop trigger if exists trg_audit_logs_immutable on audit_logs;
create trigger trg_audit_logs_immutable
  before update or delete on audit_logs
  for each row
  execute function public.prevent_audit_log_mutation();

-- 4. Atomic Sale Posting RPC with Discount Support (PostgreSQL ACID + FOR UPDATE row locks)
create or replace function post_sale_atomic(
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
  v_item jsonb;
  v_product record;
  v_qty integer;
  v_total_bottles integer := 0;
  v_total_liters numeric(12,2) := 0;
  v_subtotal integer := 0;
  v_discount integer := coalesce(p_discount_lkr, 0);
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

  if v_discount < 0 then
    raise exception 'Discount cannot be negative';
  end if;

  if p_client_txn_id is null or char_length(trim(p_client_txn_id)) < 4 then
    raise exception 'Valid client_txn_id is required';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Bill must contain at least one item';
  end if;

  -- Idempotency check
  select id into v_sale_id from sales_bills where client_txn_id = p_client_txn_id;
  if v_sale_id is not null then
    return v_sale_id;
  end if;

  insert into sales_bills (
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
    v_subtotal := v_subtotal + (v_qty * v_product.price_lkr);
    v_total_cogs := v_total_cogs + (v_qty * v_product.cost_per_bottle_lkr);
  end loop;

  if v_discount > v_subtotal then
    raise exception 'Discount % exceeds subtotal %', v_discount, v_subtotal;
  end if;

  v_total_amount := v_subtotal - v_discount;

  update sales_bills
    set total_bottles = v_total_bottles,
        total_liters = v_total_liters,
        subtotal_lkr = v_subtotal,
        discount_lkr = v_discount,
        total_amount_lkr = v_total_amount,
        total_cogs_lkr = v_total_cogs
    where id = v_sale_id;

  insert into stock_ledger (movement_type, description, packed_delta_l, bottles_delta, reason, user_name)
  values ('finished_goods_sale', p_bill_number, -v_total_liters, -v_total_bottles, 'Completed POS sale', left(trim(p_cashier_name), 60));

  if p_payment_method = 'Cash' and v_total_amount > 0 then
    insert into cash_register_entries (client_txn_id, entry_type, source, description, amount_lkr, user_name)
    values (p_client_txn_id || ':cash', 'inflow', 'Cash Sale', p_bill_number, v_total_amount, left(trim(p_cashier_name), 60));
  end if;

  insert into audit_logs (action, txn_id, txn_type, detail, updated_values, user_name, role)
  values (
    'SALE_COMPLETED',
    v_sale_id::text,
    'SALE',
    format('%s posted Rs. %s', p_bill_number, v_total_amount),
    jsonb_build_object('subtotal', v_subtotal, 'discount', v_discount, 'total', v_total_amount),
    left(trim(p_cashier_name), 60),
    v_role
  );

  return v_sale_id;
end;
$$;

-- 5. Atomic Sale Cancellation RPC (Restores unreturned stock & cash register atomically)
create or replace function cancel_sale_atomic(
  p_sale_id uuid,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_bill record;
  v_line record;
  v_rem_qty integer;
  v_bottles_restored integer := 0;
  v_liters_restored numeric(12,2) := 0;
  v_cash_reverse integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  v_role := public.current_user_role();
  if v_role not in ('Admin', 'Manager') then
    raise exception 'Only Admin or Manager can cancel a sale bill';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then
    raise exception 'Cancellation reason (min 3 chars) is required';
  end if;

  select * into v_bill from sales_bills where id = p_sale_id for update;
  if not found then raise exception 'Sale bill not found'; end if;
  if v_bill.status in ('Cancelled', 'Returned') then
    raise exception 'Bill cannot be cancelled in status %', v_bill.status;
  end if;

  for v_line in
    select sli.*, bp.liters_per_bottle
    from sale_line_items sli
    join bottle_products bp on bp.id = sli.product_id
    where sli.sale_id = p_sale_id
  loop
    v_rem_qty := greatest(0, v_line.qty - v_line.returned_qty);
    if v_rem_qty > 0 then
      update bottle_products
        set stock_bottles = stock_bottles + v_rem_qty, updated_at = now()
        where id = v_line.product_id;
      v_bottles_restored := v_bottles_restored + v_rem_qty;
      v_liters_restored := v_liters_restored + (v_rem_qty * v_line.liters_per_bottle);
    end if;
  end loop;

  v_cash_reverse := greatest(0, v_bill.total_amount_lkr - v_bill.total_refunded_lkr);

  update sales_bills
    set status = 'Cancelled',
        cancelled_at = now(),
        cancelled_by = auth.uid()::text,
        cancellation_reason = left(trim(p_reason), 140)
    where id = p_sale_id;

  if v_bottles_restored > 0 then
    insert into stock_ledger (movement_type, description, packed_delta_l, bottles_delta, reason, user_name)
    values ('sale_cancellation', 'Voided ' || v_bill.bill_number, v_liters_restored, v_bottles_restored, left(trim(p_reason), 140), auth.uid()::text);
  end if;

  if v_bill.payment_method = 'Cash' and v_cash_reverse > 0 then
    insert into cash_register_entries (client_txn_id, entry_type, source, description, amount_lkr, user_name)
    values ('void:' || p_sale_id::text, 'outflow', 'Sale Cancellation', 'Voided ' || v_bill.bill_number, v_cash_reverse, auth.uid()::text);
  end if;

  insert into audit_logs (action, txn_id, txn_type, detail, previous_values, updated_values, reason, user_name, role)
  values (
    'SALE_CANCELLED',
    p_sale_id::text,
    'SALE_CANCELLATION',
    format('Cancelled %s', v_bill.bill_number),
    jsonb_build_object('status', v_bill.status, 'total', v_bill.total_amount_lkr),
    jsonb_build_object('status', 'Cancelled', 'bottles_restored', v_bottles_restored, 'cash_reversed', v_cash_reverse),
    left(trim(p_reason), 140),
    auth.uid()::text,
    v_role
  );
end;
$$;
