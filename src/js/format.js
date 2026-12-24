export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function rp(value) {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n).toLocaleString('id-ID');
  return n < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function num(value) {
  return (Math.round(Number(value) || 0)).toLocaleString('id-ID');
}

export function fmtDate(value) {
  if (!value) return '-';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayInput() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowDateTimeInput() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${h}:${min}`;
}

export function toIsoFromLocal(localVal) {
  if (!localVal) return new Date().toISOString();
  const d = new Date(localVal);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function parseIntInput(val) {
  const cleaned = String(val ?? '').replace(/[^\d-]/g, '');
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : 0;
}

export function orderStatusBadge(status) {
  const map = {
    'belum transaksi': 'badge-neutral',
    produksi: 'badge-warning',
    ready: 'badge-info',
    selesai: 'badge-success',
  };
  return `<span class="badge ${map[status] || 'badge-neutral'}">${esc(status)}</span>`;
}

export function paymentStatusBadge(status, totalPaid = null) {
  const map = {
    lunas: 'badge-success',
    kurang: 'badge-warning',
    lebih: 'badge-info',
  };
  const label = status === 'kurang' && totalPaid === 0 ? 'kurang (0%)' : status;
  return `<span class="badge ${map[status] || 'badge-neutral'}">${esc(label)}</span>`;
}

export function payoutStatusBadge(status) {
  const map = {
    lunas: 'badge-success',
    kurang: 'badge-warning',
    lebih: 'badge-info',
    'belum ada biaya': 'badge-neutral',
  };
  return `<span class="badge ${map[status] || 'badge-neutral'}">${esc(status)}</span>`;
}

export function mutationCategoryLabel(cat) {
  const map = {
    pembayaran_pelanggan: 'Pembayaran Pelanggan',
    koreksi_pembayaran: 'Koreksi Pembayaran',
    payout_vendor: 'Payout Vendor',
    koreksi_payout: 'Koreksi Payout',
    biaya_operasional: 'Biaya Non-Sablon',
    koreksi_biaya: 'Koreksi Biaya',
    penarikan_sisihan: 'Penarikan Sisihan',
    belanja_workshop: 'Belanja Workshop',
    koreksi_belanja_workshop: 'Koreksi Belanja Workshop',
    alokasi_biaya_sablon: 'Alokasi Biaya Sablon',
    koreksi_biaya_sablon: 'Koreksi Biaya Sablon',
    alokasi_sisihan: 'Alokasi Sisihan',
    koreksi_sisihan: 'Koreksi Sisihan',
    pengambilan_manual: 'Pengambilan Manual',
    penyesuaian_manual: 'Penyesuaian Manual',
    kas_masuk_manual: 'Kas Masuk Manual',
    kas_keluar_manual: 'Kas Keluar Manual',
  };
  return map[cat] || String(cat || '').replace(/_/g, ' ');
}

export function menuLabel(menu) {
  const map = {
    transaksi: 'Transaksi',
    pembayaran: 'Pembayaran',
    biaya: 'Biaya & Sablon',
    payout: 'Payout Vendor',
    sisihan: 'Sisihan',
    mutasi_utama: 'Mutasi Utama',
    mutasi_sablon: 'Mutasi Sablon',
    master_data: 'Master Data',
    rekonsiliasi: 'Rekonsiliasi',
  };
  return map[menu] || menu;
}
