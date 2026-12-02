-- Ceylon Oil Mill Desktop — Offline Local SQLite Database Schema
-- Enables uninterrupted POS billing when internet is offline, with outbox sync.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS local_products (
  id TEXT PRIMARY KEY,
  size_label TEXT NOT NULL,
  liters_per_bottle REAL NOT NULL,
  barcode TEXT NOT NULL UNIQUE,
  price_lkr INTEGER NOT NULL,
  cost_per_bottle_lkr INTEGER NOT NULL,
  stock_bottles INTEGER NOT NULL CHECK (stock_bottles >= 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_raw_materials (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  stock_kg REAL NOT NULL CHECK (stock_kg >= 0),
  current_rate_per_kg REAL NOT NULL,
  avg_cost_per_kg REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_sales_bills (
  id TEXT PRIMARY KEY,
  client_txn_id TEXT NOT NULL UNIQUE,
  bill_number TEXT NOT NULL UNIQUE,
  customer_label TEXT NOT NULL,
  total_bottles INTEGER NOT NULL,
  total_liters REAL NOT NULL,
  subtotal_lkr INTEGER NOT NULL DEFAULT 0,
  discount_lkr INTEGER NOT NULL DEFAULT 0,
  total_amount_lkr INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Completed' CHECK (status IN ('Completed', 'Partial Return', 'Returned', 'Cancelled')),
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'synced', 'failed')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_outbox (
  id TEXT PRIMARY KEY,
  client_txn_id TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'synced', 'failed')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  synced_at TEXT
);
