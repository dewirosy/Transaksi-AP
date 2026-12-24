# PRD — Aplikasi Pencatatan Transaksi & Keuangan Bisnis (PWA)

## 1. Target Stack & Deployment
- **Perangkat Kerja**: Tablet (responsif, *touch-friendly*, PWA / *Add to Home Screen*).
- **AI Builder / IDE**: Google Antigravity.
- **Version Control**: GitHub.
- **Hosting & Backend**: Cloudflare Pages / Cloudflare Workers.
- **Database**: Cloudflare D1 (SQLite) + skema tabel terstruktur (termasuk tabel jurnal koreksi & log perubahan).

## 2. Ringkasan Produk
Web app PWA untuk mencatat transaksi bisnis **multi-item** mulai dari pemesanan, pembayaran pelanggan, pencatatan biaya (dengan **Biaya Sablon** dipisah), payout vendor/produksi, alokasi **7 pos sisihan** dengan pencatatan pengambilan manual, hingga **3 mutasi keuangan** (Utama, Sisihan, Sablon).

## 3. Master Data
- **Pelanggan**: Nama pemesan, nama perusahaan, kontak, alamat (sumber *dropdown* di Transaksi).
- **Produk**: Kode, nama produk, kategori, harga satuan default, HPP satuan default.
- **Akun Kas/Bank**: `BCA`, `BPD Bali`, `Tunai` (saldo awal & status aktif).
- **Konfigurasi Sisihan (7 Pos)**: Berbagi (5%), Qurban (5%), Pendidikan (5%), Mudik (5%), Wisata (5%), Lainnya (5%), Dana Darurat (20%).

## 4. Menu & Fitur Inti
1. **Transaksi (Multi-Item)**
   - Header: No. invoice (unik), tanggal, nama pemesan (*dropdown*), nama perusahaan, status pesanan (`belum transaksi`, `produksi`, `ready`, `selesai`), status pembayaran, keterangan.
   - Item (1 invoice = N produk): Nama pesanan (dari produk), kode, kategori, keterangan, jumlah, harga satuan, subtotal (`jumlah × harga satuan`).
   - Total jumlah pesanan = akumulasi seluruh item.
2. **Pembayaran (Pelanggan)**
   - Referensi invoice, tanggal, nama pemesan, nama perusahaan, jumlah transaksi.
   - Pembayaran 1 (DP) & Pembayaran 2 (Pelunasan/lanjutan): nominal, waktu, cara bayar (`BCA`, `BPD Bali`, `Tunai`).
   - Status sisa pembayaran: `lunas`, `kurang`, `lebih`.
3. **Biaya**
   - Referensi invoice & item (read-only dari Transaksi), input HPP satuan, **total biaya barang** (`qty × HPP satuan`).
   - Komponen biaya: **Biaya sablon** (dipisah ke Mutasi Sablon), ongkir, biaya tetap, biaya lainnya.
   - Rumus: `Total Biaya = Total Biaya Barang + Biaya Sablon + Ongkir + Tetap + Lainnya`; `Profit = Total Transaksi - Total Biaya`.
4. **Payout (Vendor / Produksi)**
   - Referensi invoice & item, acuan total biaya barang.
   - Pembayaran 1 & 2 (nominal, tanggal, cara bayar). Status `lunas` jika sesuai total biaya barang.
5. **Sisihan (7 Pos & Pengambilan Manual)**
   - Pos: Berbagi (5%), Qurban (5%), Pendidikan (5%), Mudik (5%), Wisata (5%), Lainnya (5%), Dana Darurat (20%).
   - Menampilkan **Total Sisihan** dan **Laba Bersih** (`Total Transaksi - Total Biaya - Total Sisihan`).
   - Per pos & total: **Total Isian**, **Sudah Diambil**, **Pending (Belum Diambil)**.
   - Pencatatan pengambilan manual: pilih pos, nominal, waktu, catatan, riwayat pengambilan (tidak otomatis memotong saldo rekening operasional tanpa konfirmasi).
6. **3 Mutasi Keuangan**
   - **Mutasi Utama**: Filter `BCA`, `BPD Bali`, `Tunai` (masuk dari pembayaran pelanggan; keluar dari payout/biaya non-sablon/penarikan).
   - **Mutasi Sisihan**: Rekap 7 pos + riwayat alokasi masuk & pengambilan manual.
   - **Mutasi Sablon**: Alokasi Biaya Sablon masuk & belanja workshop sablon keluar.

## 5. Aturan Edit, Rekonsiliasi & Riwayat Perubahan
- Edit setelah tersimpan wajib mengisi **alasan perubahan** dan menampilkan pratinjau dampaknya.
- Mutasi tidak dihapus diam-diam; perubahan nilai/metode bayar dicatat sebagai **baris penyesuaian/koreksi** agar saldo tetap konsisten.
- Perubahan **Biaya Sablon** memberi peringatan jika saldo Mutasi Sablon berpotensi minus.
- Perubahan **Sisihan** tidak menghapus histori pengambilan manual yang sudah terjadi; selisih ditandai untuk direkonsiliasi.
- Simpan **log perubahan** (waktu, menu/invoice, nilai lama, nilai baru, alasan).

## 6. Checklist Uji Singkat Sebelum Dipakai Harian
- [ ] Buat 1 invoice 2 item → cek total otomatis & muncul di Pembayaran/Biaya/Payout.
- [ ] Input DP BCA + pelunasan Tunai → cek status `lunas` & saldo 2 rekening di Mutasi Utama.
- [ ] Isi Biaya Sablon → cek masuk ke Mutasi Sablon; edit nilainya → cek penyesuaian & log.
- [ ] Catat sisihan 7 pos → ambil manual sebagian dari pos **Mudik** → cek `Pending` berkurang sesuai nominal.
- [ ] Install PWA di tablet, *reload* halaman, pastikan data di Cloudflare D1 tetap utuh.

## 7. Struktur Repo GitHub (Saran untuk Antigravity)
- `/src` (UI PWA & halaman menu)
- `/functions` atau `/worker` (API Cloudflare Workers)
- `/migrations` (skema tabel D1, termasuk tabel penyesuaian & log perubahan)
- `prd.md`
