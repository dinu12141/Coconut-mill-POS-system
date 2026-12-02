-- Ceylon Oil Mill POS & Operations — Explicit Data API Grants for Authenticated Role (006)
-- Note: RLS remains enabled and enforces Admin/role-level row access on every table.
-- rate_limit_buckets stays strictly restricted to service_role (no anon/authenticated grants).

grant usage on schema public to authenticated;

grant select, insert, update, delete on table
  public.profiles,
  public.raw_materials,
  public.bottle_products,
  public.oil_tank_state,
  public.suppliers,
  public.sales_bills,
  public.sale_line_items,
  public.sale_returns,
  public.expenses,
  public.payroll_records,
  public.cash_register_entries,
  public.production_batches,
  public.mill_settings
to authenticated;

grant select, insert on table
  public.purchase_rate_history,
  public.price_history,
  public.purchase_bills,
  public.stock_ledger,
  public.audit_logs
to authenticated;
