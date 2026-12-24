import { api } from '../api.js';
import { esc, rp, fmtDate, fmtDateTime, orderStatusBadge, paymentStatusBadge, payoutStatusBadge, menuLabel } from '../format.js';
import { renderKpiCard } from '../components.js';
import { openTransactionFormModal } from './transactions.js';

export async function renderDashboardView(root, { state, navigate, loadMeta }) {
  const res = await api.get('/api/dashboard');
  const d = res.data;
  const k = d.kpis;
  const accounts = d.accounts || [];
  const sablon = d.sablon || { total_in: 0, total_out: 0, balance: 0 };
  const sisihanCats = d.sisihan_categories || [];
  const openFlags = d.open_flags || [];

  state.accounts = accounts;
  state.sablonBalance = sablon.balance;
  state.openFlagsCount = openFlags.length;
  state.unpaidCount = k.unpaid_count;

  const alertsHtml =
    openFlags.length > 0 || sablon.balance < 0
      ? `
      <div class="callout ${sablon.balance < 0 ? 'callout-danger' : 'callout-warning'}">
        <div style="flex:1;">
          <strong>${openFlags.length} Perhatian Rekonsiliasi Aktif</strong>
          <div style="font-size:13px; margin-top:3px;">
            ${sablon.balance < 0 ? `Saldo Mutasi Sablon minus (${esc(rp(sablon.balance))}). ` : ''}
            ${openFlags[0] ? esc(openFlags[0].message) : ''}
          </div>
        </div>
        <button class="btn btn-secondary btn-sm" id="dash-open-recon" type="button">Periksa</button>
      </div>`
      : '';

  root.innerHTML = `
    <div class="section-stack">
      ${alertsHtml}

      <div class="grid-kpi">
        ${renderKpiCard({
          label: 'Total Transaksi',
          value: rp(k.total_omzet),
          meta: `${k.total_transaksi_count} invoice tercatat`,
          emphasis: true,
        })}
        ${renderKpiCard({
          label: 'Profit (Sebelum Sisihan)',
          value: rp(k.total_profit),
          meta: `Biaya total ${rp(k.total_biaya)}`,
          valueClass: k.total_profit < 0 ? 'text-danger' : 'text-success',
        })}
        ${renderKpiCard({
          label: 'Laba Bersih',
          value: rp(k.laba_bersih),
          meta: `Total Sisihan ${rp(k.total_sisihan)}`,
          valueClass: k.laba_bersih < 0 ? 'text-danger' : '',
        })}
        ${renderKpiCard({
          label: 'Total Kas & Bank',
          value: rp(k.total_cash),
          meta: `Piutang pelanggan ${rp(k.total_piutang)}`,
        })}
      </div>

      <div class="grid-2">
        <!-- Saldo 3 Rekening + Sablon -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Saldo Rekening &amp; Mutasi Sablon</h2>
              <p class="card-subtitle">Kas operasional terpisah dari pos workshop sablon</p>
            </div>
            <button class="btn btn-ghost btn-sm" id="dash-goto-mutasi" type="button">Lihat Mutasi</button>
          </div>
          <div class="card-body" style="display:flex; flex-direction:column; gap:10px;">
            ${accounts
              .map(
                (a) => `
              <div style="display:flex; align-items:center; justify-content:space-between; padding:11px 14px; border:1px solid var(--border); border-radius:var(--radius-sm); background:var(--surface-subtle);">
                <div>
                  <div class="fw-700">${esc(a.name)}</div>
                  <div class="text-muted" style="font-size:12px;">Masuk ${rp(a.total_in)} · Keluar ${rp(a.total_out)}</div>
                </div>
                <div class="mono fw-700" style="font-size:16px;">${rp(a.balance)}</div>
              </div>`
              )
              .join('')}
            <div style="display:flex; align-items:center; justify-content:space-between; padding:11px 14px; border:1px solid ${sablon.balance < 0 ? 'rgba(166,44,43,0.35)' : 'var(--border)'}; border-radius:var(--radius-sm); background:${sablon.balance < 0 ? 'var(--danger-bg)' : 'var(--sablon-bg)'};">
              <div>
                <div class="fw-700" style="color:${sablon.balance < 0 ? 'var(--danger)' : 'var(--sablon)'};">
                  Mutasi Sablon ${sablon.balance < 0 ? '(MINUS)' : '(Terpisah)'}
                </div>
                <div class="text-secondary" style="font-size:12px;">Alokasi ${rp(sablon.total_in)} · Belanja ${rp(sablon.total_out)}</div>
              </div>
              <div class="mono fw-700 ${sablon.balance < 0 ? 'text-danger' : ''}" style="font-size:16px;">${rp(sablon.balance)}</div>
            </div>
          </div>
        </div>

        <!-- Ringkasan 7 Pos Sisihan -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Ringkasan 7 Pos Sisihan</h2>
              <p class="card-subtitle">Sudah diambil ${rp(k.total_sisihan_diambil)} · Pending ${rp(k.total_sisihan_pending)}</p>
            </div>
            <button class="btn btn-ghost btn-sm" id="dash-goto-sisihan" type="button">Kelola Sisihan</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Pos</th>
                  <th class="num">%</th>
                  <th class="num">Total Isian</th>
                  <th class="num">Pending</th>
                </tr>
              </thead>
              <tbody>
                ${sisihanCats
                  .map(
                    (c) => `
                  <tr>
                    <td class="fw-600">${esc(c.name)} ${c.needs_reconciliation ? '<span class="badge badge-warning">Cek</span>' : ''}</td>
                    <td class="num mono">${esc(c.percentage)}%</td>
                    <td class="num mono">${rp(c.total_isian)}</td>
                    <td class="num mono fw-700 ${c.pending < 0 ? 'text-danger' : 'text-success'}">${rp(c.pending)}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Transaksi Terbaru -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Transaksi Terbaru</h2>
            <p class="card-subtitle">${k.unpaid_count} invoice menunggu pelunasan · ${k.pending_payout_count} payout vendor kurang</p>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-secondary btn-sm" id="dash-goto-tx" type="button">Semua Transaksi</button>
            <button class="btn btn-primary btn-sm" id="dash-new-tx" type="button">+ Transaksi Baru</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Tanggal</th>
                <th>Pemesan</th>
                <th class="num">Total</th>
                <th>Pesanan</th>
                <th>Bayar</th>
                <th>Payout</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${
                d.recent_transactions.length === 0
                  ? `<tr><td colspan="8" style="text-align:center; padding:28px;" class="text-muted">Belum ada transaksi. Klik "+ Transaksi Baru" untuk memulai.</td></tr>`
                  : d.recent_transactions
                      .map(
                        (t) => `
                  <tr>
                    <td class="mono fw-700">${esc(t.invoice_no)}</td>
                    <td class="nowrap">${fmtDate(t.transaction_date)}</td>
                    <td>
                      <div class="fw-600">${esc(t.customer_name)}</div>
                      <div class="text-muted" style="font-size:12px;">${esc(t.company_name || '-')}</div>
                    </td>
                    <td class="num mono fw-600">${rp(t.total_amount)}</td>
                    <td>${orderStatusBadge(t.order_status)}</td>
                    <td>${paymentStatusBadge(t.payment_status, t.total_paid)}</td>
                    <td>${payoutStatusBadge(t.payout_status)}</td>
                    <td>
                      <div class="row-actions">
                        <button class="btn btn-secondary btn-sm dash-open-tx" data-id="${t.id}" type="button">Buka</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Log Perubahan Terbaru -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Log Perubahan Terbaru</h2>
            <p class="card-subtitle">Jejak audit setiap input, koreksi, dan rekonsiliasi</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="dash-goto-audit" type="button">Lihat Semua Log</button>
        </div>
        <div class="card-body" style="padding:0;">
          ${
            d.recent_logs.length === 0
              ? `<div style="padding:20px; text-align:center;" class="text-muted">Belum ada log perubahan.</div>`
              : d.recent_logs
                  .map(
                    (log) => `
                <div style="padding:12px 20px; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; gap:14px; flex-wrap:wrap;">
                  <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <span class="badge badge-neutral">${esc(menuLabel(log.menu))}</span>
                      ${log.invoice_no ? `<span class="mono fw-700" style="font-size:12.5px;">${esc(log.invoice_no)}</span>` : ''}
                      <span class="text-muted" style="font-size:12px;">${fmtDateTime(log.created_at)}</span>
                    </div>
                    <div style="font-size:13.5px; margin-top:4px;">${esc(log.impact_summary || log.action)}</div>
                    ${log.reason ? `<div class="text-secondary" style="font-size:12.5px;">Alasan: ${esc(log.reason)}</div>` : ''}
                  </div>
                </div>`
                  )
                  .join('')
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('#dash-open-recon')?.addEventListener('click', () => navigate('audit'));
  root.querySelector('#dash-goto-mutasi')?.addEventListener('click', () => navigate('mutasi'));
  root.querySelector('#dash-goto-sisihan')?.addEventListener('click', () => navigate('sisihan'));
  root.querySelector('#dash-goto-tx')?.addEventListener('click', () => navigate('transaksi'));
  root.querySelector('#dash-goto-audit')?.addEventListener('click', () => navigate('audit'));
  root.querySelector('#dash-new-tx')?.addEventListener('click', () => {
    openTransactionFormModal({
      state,
      onSaved: async (tx) => {
        await loadMeta();
        navigate('transaksi', { txId: tx.id });
      },
    });
  });
  root.querySelectorAll('.dash-open-tx').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate('transaksi', { txId: Number(btn.dataset.id) });
    });
  });
}
