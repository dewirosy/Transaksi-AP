# Transaksi AP — Aplikasi Pencatatan Transaksi & Keuangan Bisnis (PWA)

Aplikasi web **Progressive Web App (PWA)** yang dirancang *touch-friendly* untuk tablet menggunakan **Cloudflare Workers + Static Assets + Cloudflare D1 (SQLite)**.

## Struktur Repositori

```text
├── PRD.md                    # Dokumen kebutuhan produk (PRD)
├── wrangler.toml             # Konfigurasi Cloudflare Workers, Static Assets (/src), & D1 (DB)
├── package.json              # Skrip dev, migrasi D1, seed, cek sintaks, dan deploy
├── migrations/
│   ├── 0001_initial_schema.sql   # Skema tabel lengkap + 3 mutasi append-only + rekonsiliasi & audit_logs
│   └── 0002_seed_data.sql        # Data awal: BCA, BPD Bali, Tunai, 7 pos sisihan, pelanggan, produk & contoh transaksi
├── worker/
│   ├── index.js              # Entry point Cloudflare Worker (router /api/* & fallback aset PWA)
│   ├── db.js                 # Utilitas D1, kalkulasi keuangan, sinkronisasi sisihan & audit log
│   └── routes/               # Endpoint REST API (master, transactions, payments, costs, payouts, sisihan, mutations, audit)
└── src/
    ├── index.html            # Shell aplikasi PWA responsif tablet
    ├── manifest.webmanifest  # Konfigurasi Add to Home Screen
    ├── sw.js                 # Service Worker (cache app shell, network-first untuk /api/*)
    ├── icons/                # Ikon PWA (SVG, 192px, 512px)
    ├── css/styles.css        # Design system Vanilla CSS (touch target ≥ 44px)
    └── js/                   # SPA router, komponen pratinjau dampak/alasan, & 9 halaman menu
```

## Fitur Utama

1. **Master Data**: Pelanggan, Produk (kode, kategori, harga & HPP default), Rekening (`BCA`, `BPD Bali`, `Tunai`), serta konfigurasi **7 pos Sisihan** (`Berbagi` 5%, `Qurban` 5%, `Pendidikan` 5%, `Mudik` 5%, `Wisata` 5%, `Lainnya` 5%, `Dana Darurat` 20%).
2. **Transaksi Multi-Item**: 1 invoice = N produk, auto-nomor invoice, snapshot pelanggan & produk, total qty & transaksi otomatis, serta status pesanan (`belum transaksi`, `produksi`, `ready`, `selesai`).
3. **Pembayaran Pelanggan**: Pembayaran 1 (DP) & Pembayaran 2 (Pelunasan) dengan pilihan rekening `BCA`, `BPD Bali`, `Tunai`, status otomatis `lunas` / `kurang` / `lebih`, dan otomatis masuk ke **Mutasi Utama**.
4. **Biaya & Biaya Sablon Terpisah**: Edit HPP satuan per item (`total biaya barang = qty × HPP satuan`), komponen **Biaya Sablon** terpisah ke **Mutasi Sablon**, Ongkir, Biaya Tetap, Lainnya → `Profit = Total Transaksi - Total Biaya`.
5. **Payout Vendor / Produksi**: Payout 1 & 2 mengacu ke `total biaya barang` dengan status `lunas` / `kurang` / `lebih`, otomatis tercatat keluar di **Mutasi Utama**.
6. **Sisihan (7 Pos & Pengambilan Manual)**: Menampilkan **Total Sisihan**, **Laba Bersih** (`Total Transaksi - Total Biaya - Total Sisihan`), **Total Isian**, **Sudah Diambil**, dan **Pending** per pos, plus form pengambilan manual (tidak memotong kas operasional tanpa konfirmasi).
7. **3 Mutasi Keuangan (Append-Only)**:
   - **Mutasi Utama**: filter `BCA`, `BPD Bali`, `Tunai`, filter hanya baris koreksi, tambah penyesuaian manual.
   - **Mutasi Sisihan**: rekap 7 pos & riwayat alokasi/koreksi/pengambilan manual.
   - **Mutasi Sablon**: masuk dari Biaya Sablon, keluar dari belanja workshop sablon, lengkap dengan **peringatan saldo minus**.
8. **Rekonsiliasi & Audit Log**: Edit data tersimpan **wajib mengisi alasan** dan menampilkan **pratinjau dampak** (nilai lama → baru & efek ke saldo). Mutasi tidak pernah dihapus diam-diam; perubahan dicatat sebagai baris koreksi/penyesuaian dan disimpan di tabel `audit_logs`.

## Menjalankan Secara Lokal

```bash
npm install
npm run migrate:local
npm run seed:local
npm run dev
```

Validasi sintaks cepat:

```bash
npm run check
```

## Panduan Singkat Deploy ke Cloudflare

1. **Login ke Cloudflare** via Wrangler:
   ```bash
   npx wrangler login
   ```
2. **Buat database Cloudflare D1**:
   ```bash
   npx wrangler d1 create transaksi-ap-db
   ```
   Salin `database_id` yang tampil, lalu ganti nilai `GANTI_DENGAN_DATABASE_ID_DARI_WRANGLER` di file [`wrangler.toml`](./wrangler.toml).
3. **Jalankan migrasi skema & seed data awal ke D1 remote**:
   ```bash
   npm run migrate:remote
   ```
   Skrip migrasi akan menerapkan `0001_initial_schema.sql` dan `0002_seed_data.sql` berurutan. Tidak perlu menjalankan seed terpisah pada database baru. Jika ingin memastikan/menjalankan ulang seed, `npm run seed:remote` aman karena seed menggunakan `INSERT OR IGNORE`.
4. **Deploy Worker + PWA Assets (`/src`)**:
   ```bash
   npm run deploy
   ```
5. **Pasang di Tablet (PWA)**:
   - Buka URL `*.workers.dev` (atau custom domain Anda) di Chrome/Safari tablet.
   - Tekan **Add to Home Screen / Pasang Aplikasi** (atau tombol **Pasang di Tablet (PWA)** di menu samping).

> **Catatan Deploy via GitHub / Dashboard Cloudflare**:  
> Anda juga dapat menghubungkan repo GitHub ini ke **Cloudflare Workers & Pages → Create → Workers → Connect to Git**. Pastikan binding D1 diberi nama `DB`, arahkan ke database `transaksi-ap-db`, lalu jalankan migrasi D1 di langkah 3.

## Checklist Uji Sebelum Dipakai Harian

- [ ] Buat 1 invoice 2 item → cek total otomatis & muncul di Pembayaran / Biaya / Payout.
- [ ] Input DP `BCA` + pelunasan `Tunai` → cek status `lunas` & saldo 2 rekening di Mutasi Utama.
- [ ] Isi Biaya Sablon → cek masuk ke Mutasi Sablon; edit nilainya → cek pratinjau dampak, baris koreksi & Audit Log.
- [ ] Catat pengambilan manual sebagian dari pos **Mudik** → cek nilai `Pending` berkurang sesuai nominal.
- [ ] Install PWA di tablet, *reload* halaman, pastikan data di Cloudflare D1 tetap utuh.
