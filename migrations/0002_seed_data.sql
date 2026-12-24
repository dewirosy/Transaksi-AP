-- Migration 0002: Seed Data Awal Transaksi AP
-- Aman dijalankan ulang (INSERT OR IGNORE)

-- 1. Rekening Kas/Bank
INSERT OR IGNORE INTO accounts (id, code, name, account_number, holder_name, opening_balance, is_active, sort_order) VALUES
  (1, 'BCA', 'BCA', '7720123456', 'Transaksi AP Studio', 15000000, 1, 1),
  (2, 'BPD_BALI', 'BPD Bali', '010020304050', 'Transaksi AP Studio', 8500000, 1, 2),
  (3, 'TUNAI', 'Tunai', '-', 'Kas Laci Workshop', 2000000, 1, 3);

-- 2. Konfigurasi 7 Pos Sisihan (Total 50%)
INSERT OR IGNORE INTO sisihan_categories (id, code, name, percentage, description, is_active, sort_order) VALUES
  (1, 'BERBAGI', 'Berbagi', 5, 'Alokasi sedekah, sosial, dan berbagi sesama', 1, 1),
  (2, 'QURBAN', 'Qurban', 5, 'Tabungan dana qurban tahunan', 1, 2),
  (3, 'PENDIDIKAN', 'Pendidikan', 5, 'Dana belajar, kursus, dan pendidikan', 1, 3),
  (4, 'MUDIK', 'Mudik', 5, 'Persiapan perjalanan pulang kampung', 1, 4),
  (5, 'WISATA', 'Wisata', 5, 'Dana rekreasi dan healing keluarga', 1, 5),
  (6, 'LAINNYA', 'Lainnya', 5, 'Keperluan cadangan non-rutin', 1, 6),
  (7, 'DANA_DARURAT', 'Dana Darurat', 20, 'Cadangan darurat bisnis & keluarga', 1, 7);

-- 3. Pelanggan Awal
INSERT OR IGNORE INTO customers (id, name, company_name, contact, address, notes, is_active) VALUES
  (1, 'Budi Santoso', 'PT Bali Kreasi Nusantara', '0812-3456-7890', 'Jl. Sunset Road No. 88, Kuta, Badung', 'Pelanggan corporate rutin order seragam', 1),
  (2, 'Ni Luh Ayu Pratami', 'Kopi Kintamani Roastery', '0819-9876-5432', 'Jl. Raya Ubud No. 14, Gianyar', 'Order merchandise & kaos barista', 1),
  (3, 'Hendra Wijaya', 'Komunitas Lari Denpasar', '0813-2233-4455', 'Jl. Puputan Renon No. 25, Denpasar', 'Order jersey & totebag event lari', 1);

-- 4. Produk Awal
INSERT OR IGNORE INTO products (id, code, name, category, default_price, default_hpp, is_active) VALUES
  (1, 'KAO-01', 'Kaos Cotton Combed 30s', 'Kaos', 85000, 42000, 1),
  (2, 'POL-02', 'Polo Shirt Lacoste CVC', 'Polo', 125000, 68000, 1),
  (3, 'TOT-03', 'Tote Bag Kanvas Premium', 'Merchandise', 45000, 22000, 1),
  (4, 'HOD-04', 'Hoodie Fleece Tebal', 'Jaket', 195000, 110000, 1),
  (5, 'TOP-05', 'Topi Baseball Drill', 'Aksesoris', 50000, 25000, 1);

-- 5. Transaksi Contoh 1: INV-202612-001 (Selesai, Lunas, 2 Item)
INSERT OR IGNORE INTO transactions (id, invoice_no, transaction_date, customer_id, customer_name, company_name, order_status, notes, total_qty, total_amount, created_at, updated_at) VALUES
  (1, 'INV-202612-001', '2026-12-10', 2, 'Ni Luh Ayu Pratami', 'Kopi Kintamani Roastery', 'selesai', 'Kaos barista hitam sablon emas & tote bag promo opening', 80, 5200000, '2026-12-10T10:00:00.000Z', '2026-12-16T14:30:00.000Z');

INSERT OR IGNORE INTO transaction_items (id, transaction_id, product_id, item_code, item_name, category, notes, qty, unit_price, subtotal, hpp_unit, hpp_total, sort_order) VALUES
  (1, 1, 1, 'KAO-01', 'Kaos Cotton Combed 30s', 'Kaos', 'Hitam L/XL, sablon dada & punggung', 40, 85000, 3400000, 42000, 1680000, 1),
  (2, 1, 3, 'TOT-03', 'Tote Bag Kanvas Premium', 'Merchandise', 'Natural cream, sablon 1 warna', 40, 45000, 1800000, 22000, 880000, 2);

INSERT OR IGNORE INTO payments (id, transaction_id, slot, label, amount, paid_at, account_id, account_name, notes) VALUES
  (1, 1, 1, 'DP', 2500000, '2026-12-10T10:15:00.000Z', 1, 'BCA', 'DP transfer BCA dari owner'),
  (2, 1, 2, 'Pelunasan', 2700000, '2026-12-16T14:30:00.000Z', 3, 'Tunai', 'Pelunasan tunai saat pengambilan barang');

INSERT OR IGNORE INTO transaction_costs (id, transaction_id, total_goods_cost, sablon_cost, shipping_cost, fixed_cost, other_cost, non_sablon_account_id, track_non_sablon_in_main, total_cost, profit, notes) VALUES
  (1, 1, 2560000, 600000, 120000, 150000, 70000, 3, 1, 3500000, 1700000, 'Sablon emas plastisol + packing kardus & kirim Gianyar');

INSERT OR IGNORE INTO payouts (id, transaction_id, slot, label, vendor_name, amount, paid_at, account_id, account_name, notes) VALUES
  (1, 1, 1, 'Payout 1', 'Konveksi Maju Jaya', 1500000, '2026-12-11T09:00:00.000Z', 1, 'BCA', 'DP jahit kaos & tote bag'),
  (2, 1, 2, 'Payout 2', 'Konveksi Maju Jaya', 1060000, '2026-12-15T16:00:00.000Z', 2, 'BPD Bali', 'Pelunasan produksi barang');

-- Alokasi Sisihan TX 1 (Profit = 1.700.000)
INSERT OR IGNORE INTO sisihan_allocations (id, transaction_id, category_id, category_name, percentage, basis_profit, allocated_amount, needs_reconciliation) VALUES
  (1, 1, 1, 'Berbagi', 5, 1700000, 85000, 0),
  (2, 1, 2, 'Qurban', 5, 1700000, 85000, 0),
  (3, 1, 3, 'Pendidikan', 5, 1700000, 85000, 0),
  (4, 1, 4, 'Mudik', 5, 1700000, 85000, 0),
  (5, 1, 5, 'Wisata', 5, 1700000, 85000, 0),
  (6, 1, 6, 'Lainnya', 5, 1700000, 85000, 0),
  (7, 1, 7, 'Dana Darurat', 20, 1700000, 340000, 0);

-- 6. Transaksi Contoh 2: INV-202612-002 (Produksi, Kurang, 2 Item)
INSERT OR IGNORE INTO transactions (id, invoice_no, transaction_date, customer_id, customer_name, company_name, order_status, notes, total_qty, total_amount, created_at, updated_at) VALUES
  (2, 'INV-202612-002', '2026-12-20', 1, 'Budi Santoso', 'PT Bali Kreasi Nusantara', 'produksi', 'Seragam tim lapangan & topi event tahun baru', 45, 4125000, '2026-12-20T11:00:00.000Z', '2026-12-21T10:00:00.000Z');

INSERT OR IGNORE INTO transaction_items (id, transaction_id, product_id, item_code, item_name, category, notes, qty, unit_price, subtotal, hpp_unit, hpp_total, sort_order) VALUES
  (3, 2, 2, 'POL-02', 'Polo Shirt Lacoste CVC', 'Polo', 'Navy kerah abu, bordir logo kiri', 25, 125000, 3125000, 68000, 1700000, 1),
  (4, 2, 5, 'TOP-05', 'Topi Baseball Drill', 'Aksesoris', 'Hitam, bordir depan', 20, 50000, 1000000, 25000, 500000, 2);

INSERT OR IGNORE INTO payments (id, transaction_id, slot, label, amount, paid_at, account_id, account_name, notes) VALUES
  (3, 2, 1, 'DP', 2000000, '2026-12-20T11:20:00.000Z', 2, 'BPD Bali', 'DP 50% transfer BPD Bali');

INSERT OR IGNORE INTO transaction_costs (id, transaction_id, total_goods_cost, sablon_cost, shipping_cost, fixed_cost, other_cost, non_sablon_account_id, track_non_sablon_in_main, total_cost, profit, notes) VALUES
  (2, 2, 2200000, 450000, 75000, 100000, 0, 2, 1, 2825000, 1300000, 'Alokasi sablon & film bordir + ongkir Kuta');

INSERT OR IGNORE INTO payouts (id, transaction_id, slot, label, vendor_name, amount, paid_at, account_id, account_name, notes) VALUES
  (3, 2, 1, 'Payout 1', 'CV Jahit Sejahtera', 1000000, '2026-12-21T10:00:00.000Z', 1, 'BCA', 'DP produksi polo & topi');

-- Alokasi Sisihan TX 2 (Profit = 1.300.000)
INSERT OR IGNORE INTO sisihan_allocations (id, transaction_id, category_id, category_name, percentage, basis_profit, allocated_amount, needs_reconciliation) VALUES
  (8, 2, 1, 'Berbagi', 5, 1300000, 65000, 0),
  (9, 2, 2, 'Qurban', 5, 1300000, 65000, 0),
  (10, 2, 3, 'Pendidikan', 5, 1300000, 65000, 0),
  (11, 2, 4, 'Mudik', 5, 1300000, 65000, 0),
  (12, 2, 5, 'Wisata', 5, 1300000, 65000, 0),
  (13, 2, 6, 'Lainnya', 5, 1300000, 65000, 0),
  (14, 2, 7, 'Dana Darurat', 20, 1300000, 260000, 0);

-- 7. Contoh Pengambilan Manual Sisihan (Mudik)
INSERT OR IGNORE INTO sisihan_withdrawals (id, category_id, category_name, amount, withdrawn_at, notes, deduct_main_account, account_id, account_name) VALUES
  (1, 4, 'Mudik', 50000, '2026-12-18T15:00:00.000Z', 'Pengambilan sebagian pos Mudik untuk DP tiket', 0, NULL, '');

-- 8. Contoh Belanja Workshop Sablon
INSERT OR IGNORE INTO sablon_expenses (id, title, category, amount, spent_at, deduct_main_account, account_id, account_name, notes) VALUES
  (1, 'Tinta Plastisol Putih & Screen T61', 'Bahan Sablon', 250000, '2026-12-17T13:20:00.000Z', 1, 3, 'Tunai', 'Stok bulanan workshop sablon');

-- 9. Mutasi Utama (Konsisten dengan transaksi & pengeluaran di atas)
INSERT OR IGNORE INTO main_mutations (id, mutated_at, account_id, account_name, direction, amount, category, ref_type, ref_id, invoice_no, description, is_adjustment) VALUES
  (1, '2026-12-10T10:15:00.000Z', 1, 'BCA', 'in', 2500000, 'pembayaran_pelanggan', 'payment', 1, 'INV-202612-001', 'DP Pembayaran pelanggan - Kopi Kintamani Roastery', 0),
  (2, '2026-12-11T09:00:00.000Z', 1, 'BCA', 'out', 1500000, 'payout_vendor', 'payout', 1, 'INV-202612-001', 'Payout 1 Konveksi Maju Jaya', 0),
  (3, '2026-12-12T10:00:00.000Z', 3, 'Tunai', 'out', 190000, 'biaya_operasional', 'cost', 1, 'INV-202612-001', 'Biaya non-sablon (Ongkir Rp 120.000 + Lainnya Rp 70.000)', 0),
  (4, '2026-12-12T10:05:00.000Z', 1, 'BCA', 'out', 150000, 'biaya_operasional', 'cost', 1, 'INV-202612-001', 'Biaya tetap operasional INV-202612-001', 0),
  (5, '2026-12-15T16:00:00.000Z', 2, 'BPD Bali', 'out', 1060000, 'payout_vendor', 'payout', 2, 'INV-202612-001', 'Payout 2 Konveksi Maju Jaya', 0),
  (6, '2026-12-16T14:30:00.000Z', 3, 'Tunai', 'in', 2700000, 'pembayaran_pelanggan', 'payment', 2, 'INV-202612-001', 'Pelunasan pelanggan - Kopi Kintamani Roastery', 0),
  (7, '2026-12-17T13:20:00.000Z', 3, 'Tunai', 'out', 250000, 'belanja_workshop', 'sablon_expense', 1, '', 'Belanja workshop: Tinta Plastisol Putih & Screen T61', 0),
  (8, '2026-12-20T11:20:00.000Z', 2, 'BPD Bali', 'in', 2000000, 'pembayaran_pelanggan', 'payment', 3, 'INV-202612-002', 'DP Pembayaran pelanggan - PT Bali Kreasi Nusantara', 0),
  (9, '2026-12-20T12:00:00.000Z', 2, 'BPD Bali', 'out', 175000, 'biaya_operasional', 'cost', 2, 'INV-202612-002', 'Biaya non-sablon (Ongkir Rp 75.000 + Tetap Rp 100.000)', 0),
  (10, '2026-12-21T10:00:00.000Z', 1, 'BCA', 'out', 1000000, 'payout_vendor', 'payout', 3, 'INV-202612-002', 'Payout 1 CV Jahit Sejahtera', 0);

-- 10. Mutasi Sisihan
INSERT OR IGNORE INTO sisihan_mutations (id, mutated_at, category_id, category_name, direction, amount, category, ref_type, ref_id, invoice_no, description, is_adjustment) VALUES
  (1, '2026-12-16T14:35:00.000Z', 1, 'Berbagi', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (2, '2026-12-16T14:35:00.000Z', 2, 'Qurban', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (3, '2026-12-16T14:35:00.000Z', 3, 'Pendidikan', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (4, '2026-12-16T14:35:00.000Z', 4, 'Mudik', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (5, '2026-12-16T14:35:00.000Z', 5, 'Wisata', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (6, '2026-12-16T14:35:00.000Z', 6, 'Lainnya', 'in', 85000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 5% dari profit INV-202612-001', 0),
  (7, '2026-12-16T14:35:00.000Z', 7, 'Dana Darurat', 'in', 340000, 'alokasi_sisihan', 'transaction', 1, 'INV-202612-001', 'Alokasi 20% dari profit INV-202612-001', 0),
  (8, '2026-12-18T15:00:00.000Z', 4, 'Mudik', 'out', 50000, 'pengambilan_manual', 'withdrawal', 1, '', 'Pengambilan sebagian pos Mudik untuk DP tiket (tidak potong kas operasional)', 0),
  (9, '2026-12-20T12:05:00.000Z', 1, 'Berbagi', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (10, '2026-12-20T12:05:00.000Z', 2, 'Qurban', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (11, '2026-12-20T12:05:00.000Z', 3, 'Pendidikan', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (12, '2026-12-20T12:05:00.000Z', 4, 'Mudik', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (13, '2026-12-20T12:05:00.000Z', 5, 'Wisata', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (14, '2026-12-20T12:05:00.000Z', 6, 'Lainnya', 'in', 65000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 5% dari profit INV-202612-002', 0),
  (15, '2026-12-20T12:05:00.000Z', 7, 'Dana Darurat', 'in', 260000, 'alokasi_sisihan', 'transaction', 2, 'INV-202612-002', 'Alokasi 20% dari profit INV-202612-002', 0);

-- 11. Mutasi Sablon
INSERT OR IGNORE INTO sablon_mutations (id, mutated_at, direction, amount, category, ref_type, ref_id, invoice_no, description, is_adjustment) VALUES
  (1, '2026-12-12T10:10:00.000Z', 'in', 600000, 'alokasi_biaya_sablon', 'cost', 1, 'INV-202612-001', 'Alokasi Biaya Sablon INV-202612-001 (Kopi Kintamani Roastery)', 0),
  (2, '2026-12-17T13:20:00.000Z', 'out', 250000, 'belanja_workshop', 'sablon_expense', 1, '', 'Belanja workshop: Tinta Plastisol Putih & Screen T61', 0),
  (3, '2026-12-20T12:10:00.000Z', 'in', 450000, 'alokasi_biaya_sablon', 'cost', 2, 'INV-202612-002', 'Alokasi Biaya Sablon INV-202612-002 (PT Bali Kreasi Nusantara)', 0);

-- 12. Audit Log Awal
INSERT OR IGNORE INTO audit_logs (id, created_at, menu, entity_type, entity_id, invoice_no, action, old_value, new_value, impact_summary, reason, actor) VALUES
  (1, '2026-12-10T10:00:00.000Z', 'transaksi', 'transaction', 1, 'INV-202612-001', 'create', NULL, '{"total_qty":80,"total_amount":5200000}', 'Transaksi baru 2 item dibuat dengan total Rp 5.200.000', 'Pencatatan order awal Kopi Kintamani Roastery', 'Admin'),
  (2, '2026-12-18T15:00:00.000Z', 'sisihan', 'sisihan_withdrawal', 1, '', 'withdraw', NULL, '{"category":"Mudik","amount":50000}', 'Pending pos Mudik berkurang Rp 50.000 (kas operasional tidak terpotong)', 'Pengambilan sebagian pos Mudik untuk DP tiket', 'Admin'),
  (3, '2026-12-20T11:00:00.000Z', 'transaksi', 'transaction', 2, 'INV-202612-002', 'create', NULL, '{"total_qty":45,"total_amount":4125000}', 'Transaksi baru 2 item dibuat dengan total Rp 4.125.000', 'Pencatatan order seragam & topi PT Bali Kreasi Nusantara', 'Admin');
