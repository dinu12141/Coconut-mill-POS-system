-- Ceylon Oil Mill POS & Operations — Admin Bootstrap, Mill Settings, Indexes & Master Seed (004)

-- 1. Single-row Mill Profile & Customizable Receipt Format Settings
create table if not exists public.mill_settings (
  id integer primary key default 1 check (id = 1),
  shop_name text not null default 'Ceylon Oil Mill' check (char_length(shop_name) <= 80),
  shop_address text not null default 'No. 42, Mill Road, Kurunegala' check (char_length(shop_address) <= 140),
  shop_phone text not null default '037 224 8910' check (char_length(shop_phone) <= 24),
  scanner_mode text not null default 'USB Keyboard Wedge (Enter)',
  printer_width text not null default '80 mm Thermal' check (printer_width in ('80 mm Thermal', '58 mm Thermal')),
  auto_print_receipt boolean not null default true,
  label_printer_enabled boolean not null default true,
  receipt_format jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.mill_settings enable row level security;

create policy mill_settings_read_auth on public.mill_settings
  for select to authenticated
  using ((select auth.uid()) is not null);

create policy mill_settings_admin_write on public.mill_settings
  for all to authenticated
  using (public.current_user_role() = 'Admin')
  with check (public.current_user_role() = 'Admin');

-- 2. First-User Admin Bootstrap Trigger (only promotes the VERY FIRST auth user when profiles is empty)
create or replace function public.handle_first_admin_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display_name text;
begin
  if not exists (select 1 from public.profiles) then
    v_display_name := coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      split_part(coalesce(new.email, 'Admin'), '@', 1),
      'Admin'
    );
    insert into public.profiles (id, full_name, role)
    values (new.id, left(v_display_name, 60), 'Admin')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.handle_first_admin_user() from public;

create trigger on_auth_user_created_bootstrap_admin
  after insert on auth.users
  for each row
  execute function public.handle_first_admin_user();

-- 3. Performance Indexes for Hot Operational Queries & Foreign Keys
create index if not exists idx_sales_bills_created_at on public.sales_bills (created_at desc);
create index if not exists idx_purchase_bills_created_at on public.purchase_bills (created_at desc);
create index if not exists idx_sale_line_items_sale_id on public.sale_line_items (sale_id);
create index if not exists idx_sale_line_items_product_id on public.sale_line_items (product_id);
create index if not exists idx_production_batches_created_at on public.production_batches (created_at desc);
create index if not exists idx_cash_register_created_at on public.cash_register_entries (created_at desc);
create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);

-- 4. Seed Single-Row Operational Defaults & Sri Lankan Coconut Oil Master Catalog
insert into public.oil_tank_state (id, bulk_oil_l, bulk_cost_per_liter_lkr)
values (1, 140.00, 1450)
on conflict (id) do nothing;

insert into public.mill_settings (id, shop_name, shop_address, shop_phone, receipt_format)
values (
  1,
  'Ceylon Oil Mill',
  'No. 42, Mill Road, Kurunegala',
  '037 224 8910',
  '{
    "receiptHeaderTagline": "Pure Coconut Oil & Copra Mill",
    "receiptHeaderExtra": "",
    "receiptHeaderAlign": "center",
    "saleBillTitle": "SALES RECEIPT",
    "purchaseBillTitle": "COCONUT PURCHASE BILL",
    "showBillTitle": true,
    "showHeaderContact": true,
    "showDateTime": true,
    "showPartyDetails": true,
    "showCashierOrRef": true,
    "showWeightBreakdown": true,
    "showBarcode": true,
    "showSignatureLine": false,
    "billFontSize": "standard",
    "billDividerStyle": "dashed",
    "receiptFooterLine1": "Thank you for doing business with Ceylon Oil Mill!",
    "receiptFooterLine2": "Fresh cold-pressed & white coconut oil · Kurunegala",
    "receiptFooterLine3": ""
  }'::jsonb
)
on conflict (id) do nothing;

insert into public.raw_materials (id, name, sinhala_name, stock_kg, current_rate_per_kg, avg_cost_per_kg, low_stock_threshold_kg)
values
  ('amu-pol', 'Amu pol', 'අමු පොල්', 465.000, 115.00, 112.00, 100.000),
  ('dc-coconut', 'DC coconut', 'DC පොල්', 155.000, 100.00, 98.00, 80.000),
  ('koppara', 'Koppara', 'කොප්පරා', 95.000, 157.00, 152.00, 50.000)
on conflict (id) do nothing;

insert into public.bottle_products (id, size_label, liters_per_bottle, barcode, price_lkr, cost_per_bottle_lkr, stock_bottles, low_stock_threshold)
values
  ('prod-250ml', '250 ml', 0.250, '200000000025', 250, 195, 22, 6),
  ('prod-500ml', '500 ml', 0.500, '200000000050', 470, 385, 286, 10),
  ('prod-750ml', '750 ml', 0.750, '200000000075', 680, 575, 4, 6),
  ('prod-1l', '1 L', 1.000, '200000000100', 898, 760, 7, 8),
  ('prod-2l', '2 L', 2.000, '200000000200', 1750, 1510, 3, 5),
  ('prod-5l', '5 L', 5.000, '200000000500', 4300, 3750, 2, 4)
on conflict (id) do nothing;
