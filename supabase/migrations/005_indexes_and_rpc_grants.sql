-- Ceylon Oil Mill POS & Operations — Security Grants & Covering Foreign-Key Indexes (005)

-- 1. Restrict SECURITY DEFINER RPC execution strictly to authenticated users (revoke anon/public)
revoke all on function public.post_sale_atomic(text, text, text, text, text, jsonb, integer) from public, anon;
grant execute on function public.post_sale_atomic(text, text, text, text, text, jsonb, integer) to authenticated;

revoke all on function public.cancel_sale_atomic(uuid, text) from public, anon;
grant execute on function public.cancel_sale_atomic(uuid, text) to authenticated;

revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated;

-- 2. Covering indexes for all remaining foreign keys (Supabase Performance Advisor 0001)
create index if not exists idx_price_history_product_id on public.price_history (product_id);
create index if not exists idx_price_history_changed_by on public.price_history (changed_by);
create index if not exists idx_production_batches_material_id on public.production_batches (material_id);
create index if not exists idx_production_batches_created_by on public.production_batches (created_by);
create index if not exists idx_purchase_bills_supplier_id on public.purchase_bills (supplier_id);
create index if not exists idx_purchase_bills_material_id on public.purchase_bills (material_id);
create index if not exists idx_purchase_bills_created_by on public.purchase_bills (created_by);
create index if not exists idx_purchase_rate_history_material_id on public.purchase_rate_history (material_id);
create index if not exists idx_purchase_rate_history_changed_by on public.purchase_rate_history (changed_by);
create index if not exists idx_sale_returns_sale_id on public.sale_returns (sale_id);
create index if not exists idx_sale_returns_product_id on public.sale_returns (product_id);
