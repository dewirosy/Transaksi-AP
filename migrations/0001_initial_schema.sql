-- Migration 0001: Skema Awal Aplikasi Pencatatan Transaksi & Keuangan Bisnis (Transaksi AP)
-- Target: Cloudflare D1 (SQLite)

PRAGMA foreign_keys = ON;

-- ============================================================
-- 1. MASTER DATA
-- ============================================================

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  default_price INTEGER NOT NULL DEFAULT 0,
  default_hpp INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  account_number TEXT NOT NULL DEFAULT '',
  holder_name TEXT NOT NULL DEFAULT '',
  opening_balance INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sisihan_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  percentage REAL NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 2. TRANSAKSI MULTI-ITEM
-- ============================================================

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no TEXT NOT NULL UNIQUE,
  transaction_date TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  order_status TEXT NOT NULL DEFAULT 'belum transaksi'
    CHECK (order_status IN ('belum transaksi', 'produksi', 'ready', 'selesai')),
  notes TEXT NOT NULL DEFAULT '',
  total_qty INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transaction_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  item_code TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL DEFAULT 0,
  hpp_unit INTEGER NOT NULL DEFAULT 0,
  hpp_total INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- ============================================================
-- 3. PEMBAYARAN PELANGGAN (DP & PELUNASAN)
-- ============================================================

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot IN (1, 2)),
  label TEXT NOT NULL DEFAULT 'DP',
  amount INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  account_name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(transaction_id, slot)
);

-- ============================================================
-- 4. BIAYA (HPP, SABLON TERPISAH, ONGKIR, TETAP, LAINNYA)
-- ============================================================

CREATE TABLE IF NOT EXISTS transaction_costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  total_goods_cost INTEGER NOT NULL DEFAULT 0,
  sablon_cost INTEGER NOT NULL DEFAULT 0,
  shipping_cost INTEGER NOT NULL DEFAULT 0,
  fixed_cost INTEGER NOT NULL DEFAULT 0,
  other_cost INTEGER NOT NULL DEFAULT 0,
  non_sablon_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  track_non_sablon_in_main INTEGER NOT NULL DEFAULT 1,
  total_cost INTEGER NOT NULL DEFAULT 0,
  profit INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 5. PAYOUT VENDOR / PRODUKSI (1 & 2)
-- ============================================================

CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot IN (1, 2)),
  label TEXT NOT NULL DEFAULT 'Payout 1',
  vendor_name TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  account_name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(transaction_id, slot)
);

-- ============================================================
-- 6. SISIHAN (ALOKASI PER INVOICE × 7 POS & PENGAMBILAN MANUAL)
-- ============================================================

CREATE TABLE IF NOT EXISTS sisihan_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES sisihan_categories(id),
  category_name TEXT NOT NULL,
  percentage REAL NOT NULL DEFAULT 0,
  basis_profit INTEGER NOT NULL DEFAULT 0,
  allocated_amount INTEGER NOT NULL DEFAULT 0,
  needs_reconciliation INTEGER NOT NULL DEFAULT 0,
  reconciliation_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(transaction_id, category_id)
);

CREATE TABLE IF NOT EXISTS sisihan_withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES sisihan_categories(id),
  category_name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  withdrawn_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  deduct_main_account INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  account_name TEXT NOT NULL DEFAULT '',
  is_corrected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 7. BELANJA WORKSHOP SABLON (SUMBER KELUAR MUTASI SABLON)
-- ============================================================

CREATE TABLE IF NOT EXISTS sablon_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Bahan Sablon',
  amount INTEGER NOT NULL DEFAULT 0,
  spent_at TEXT NOT NULL,
  deduct_main_account INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  account_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 8. TIGA MUTASI KEUANGAN (APPEND-ONLY + BARIS KOREKSI)
-- ============================================================

-- 8A. Mutasi Utama (BCA, BPD Bali, Tunai)
CREATE TABLE IF NOT EXISTS main_mutations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mutated_at TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  account_name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  category TEXT NOT NULL,
  ref_type TEXT NOT NULL DEFAULT 'manual',
  ref_id INTEGER,
  invoice_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  is_adjustment INTEGER NOT NULL DEFAULT 0,
  adjustment_reason TEXT NOT NULL DEFAULT '',
  related_mutation_id INTEGER REFERENCES main_mutations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8B. Mutasi Sisihan (Alokasi masuk, koreksi, pengambilan manual)
CREATE TABLE IF NOT EXISTS sisihan_mutations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mutated_at TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES sisihan_categories(id),
  category_name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  category TEXT NOT NULL,
  ref_type TEXT NOT NULL DEFAULT 'manual',
  ref_id INTEGER,
  invoice_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  is_adjustment INTEGER NOT NULL DEFAULT 0,
  adjustment_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8C. Mutasi Sablon (Masuk Biaya Sablon, keluar Belanja Workshop)
CREATE TABLE IF NOT EXISTS sablon_mutations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mutated_at TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  category TEXT NOT NULL,
  ref_type TEXT NOT NULL DEFAULT 'manual',
  ref_id INTEGER,
  invoice_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  is_adjustment INTEGER NOT NULL DEFAULT 0,
  adjustment_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 9. REKONSILIASI & AUDIT LOG PERUBAHAN
-- ============================================================

CREATE TABLE IF NOT EXISTS reconciliation_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flag_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  invoice_no TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'danger')),
  message TEXT NOT NULL,
  amount_diff INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_note TEXT NOT NULL DEFAULT '',
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  menu TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  invoice_no TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  impact_summary TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT 'Admin'
);

-- ============================================================
-- INDEXES FOR FAST QUERIES ON D1
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(order_status);
CREATE INDEX IF NOT EXISTS idx_transaction_items_tx ON transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_payments_tx ON payments(transaction_id);
CREATE INDEX IF NOT EXISTS idx_payouts_tx ON payouts(transaction_id);
CREATE INDEX IF NOT EXISTS idx_sisihan_alloc_tx ON sisihan_allocations(transaction_id);
CREATE INDEX IF NOT EXISTS idx_sisihan_alloc_cat ON sisihan_allocations(category_id);
CREATE INDEX IF NOT EXISTS idx_sisihan_withdraw_cat ON sisihan_withdrawals(category_id);
CREATE INDEX IF NOT EXISTS idx_main_mutations_acc ON main_mutations(account_id, mutated_at DESC);
CREATE INDEX IF NOT EXISTS idx_main_mutations_ref ON main_mutations(ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_sisihan_mutations_cat ON sisihan_mutations(category_id, mutated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sablon_mutations_date ON sablon_mutations(mutated_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_invoice ON audit_logs(invoice_no);
CREATE INDEX IF NOT EXISTS idx_recon_flags_status ON reconciliation_flags(status, created_at DESC);
