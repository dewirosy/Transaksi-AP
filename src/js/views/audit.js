import { api } from '../api.js';
import { esc, rp, fmtDateTime, menuLabel, paymentStatusBadge, payoutStatusBadge } from '../format.js';
import { openModal, toast } from '../components.js';

export async function renderAuditView(root, { loadMeta, navigate }) {
  const [reconRes, logsRes] = await Promise.all([api.get('/api/reconciliation'), api.get('/api/audit-logs')]);
  const recon = reconRes.data;
  const allLogs = logsRes.data || [];

  const openFlags = (recon.flags || []).filter((f) => f.status === 'open');
  const resolvedFlags = (recon.flags || []).filter((f) => f.status === 'resolved');

  root.innerHTML = `
    <div class="section-stack">
      ${
        recon.sablon.balance < 0
          ? `<div class="callout callout-danger">
              <span><strong>PERINGATAN SALDO MINUS SABLON:</strong> Saldo Mutasi Sablon saat ini <strong>${rp(recon.sablon.balance)}</strong>. Periksa alokasi Biaya Sablon dan belanja workshop.</span>
            </div>`
          : `<div class="callout callout-success">
              <span>Saldo Mutasi Sablon sehat: <strong class="mono">${rp(recon.sablon.balance)}</strong> · ${openFlags.length} flag rekonsiliasi terbuka.</span>
            </div>`
      }

      <!-- Flag Rekonsiliasi -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Status Rekonsiliasi &amp; Peringatan</h2>
            <p class="card-subtitle">Semua selisih pembayaran, payout, sisihan, dan saldo minus Sablon</p>
          </div>
        </div>
        <div class="card-body section-stack">
          ${
            openFlags.length === 0
              ? `<div class="text-muted" style="font-size:13.5px;">Tidak ada flag rekonsiliasi terbuka.</div>`
              : openFlags
                  .map(
                    (f) => `
                  <div class="callout ${f.severity === 'danger' ? 'callout-danger' : 'callout-warning'}" style="justify-content:space-between; align-items:center; flex-wrap:wrap;">
                    <div style="flex:1; min-width:220px;">
                      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <strong>${esc(f.flag_type.replace(/_/g, ' '))}</strong>
                        ${f.invoice_no ? `<span class="mono fw-700">${esc(f.invoice_no)}</span>` : ''}
                      </div>
                      <div style="font-size:13px; margin-top:3px;">${esc(f.message)}</div>
                    </div>
                    <button class="btn btn-secondary btn-sm btn-resolve-flag" data-id="${f.id}" type="button">Tandai Selesai</button>
                  </div>`
                  )
                  .join('')
          }

          <div class="grid-2">
            <div style="border:1px solid var(--border); border-radius:var(--radius-sm); overflow:hidden;">
              <div style="padding:10px 14px; background:var(--surface-subtle); font-weight:700; font-size:13px; border-bottom:1px solid var(--border);">
                Pembayaran Belum Lunas / Lebih (${recon.payment_discrepancies.length})
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <tbody>
                    ${
                      recon.payment_discrepancies.length === 0
                        ? `<tr><td class="text-muted" style="padding:16px;">Semua pembayaran pelanggan lunas.</td></tr>`
                        : recon.payment_discrepancies
                            .map(
                              (p) => `
                            <tr>
                              <td class="mono fw-700">${esc(p.invoice_no)}</td>
                              <td>${paymentStatusBadge(p.status, p.total_paid)}</td>
                              <td class="num mono">${rp(p.diff)}</td>
                              <td style="text-align:right;"><button class="btn btn-ghost btn-sm btn-recon-pay" data-id="${p.id}" type="button">Buka</button></td>
                            </tr>`
                            )
                            .join('')
                    }
                  </tbody>
                </table>
              </div>
            </div>

            <div style="border:1px solid var(--border); border-radius:var(--radius-sm); overflow:hidden;">
              <div style="padding:10px 14px; background:var(--surface-subtle); font-weight:700; font-size:13px; border-bottom:1px solid var(--border);">
                Payout Vendor Belum Lunas / Lebih (${recon.payout_discrepancies.length})
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <tbody>
                    ${
                      recon.payout_discrepancies.length === 0
                        ? `<tr><td class="text-muted" style="padding:16px;">Semua payout vendor sesuai total biaya barang.</td></tr>`
                        : recon.payout_discrepancies
                            .map(
                              (p) => `
                            <tr>
                              <td class="mono fw-700">${esc(p.invoice_no)}</td>
                              <td>${payoutStatusBadge(p.status)}</td>
                              <td class="num mono">${rp(p.diff)}</td>
                              <td style="text-align:right;"><button class="btn btn-ghost btn-sm btn-recon-po" data-id="${p.id}" type="button">Buka</button></td>
                            </tr>`
                            )
                            .join('')
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          ${
            resolvedFlags.length > 0
              ? `<div style="font-size:12.5px; color:var(--text-muted);">${resolvedFlags.length} flag sebelumnya telah ditandai direkonsiliasi.</div>`
              : ''
          }
        </div>
      </div>

      <!-- Tabel Audit Log -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Log Perubahan (Audit Trail)</h2>
            <p class="card-subtitle">Menyimpan waktu, menu/invoice, nilai lama, nilai baru, dampak, dan alasan</p>
          </div>
          <div class="toolbar-group">
            <select id="log-filter-menu" class="select" style="min-height:38px; max-width:170px;">
              <option value="all">Semua Menu</option>
              <option value="transaksi">Transaksi</option>
              <option value="pembayaran">Pembayaran</option>
              <option value="biaya">Biaya &amp; Sablon</option>
              <option value="payout">Payout Vendor</option>
              <option value="sisihan">Sisihan</option>
              <option value="mutasi_utama">Mutasi Utama</option>
              <option value="mutasi_sablon">Mutasi Sablon</option>
              <option value="master_data">Master Data</option>
              <option value="rekonsiliasi">Rekonsiliasi</option>
            </select>
            <input id="log-search" class="input" style="min-height:38px; max-width:220px;" type="search" placeholder="Cari invoice / alasan..." />
          </div>
        </div>
        <div class="table-wrap" id="audit-log-table-wrap"></div>
      </div>
    </div>
  `;

  const menuEl = root.querySelector('#log-filter-menu');
  const searchEl = root.querySelector('#log-search');
  const tableWrap = root.querySelector('#audit-log-table-wrap');

  function renderLogs() {
    const m = menuEl.value;
    const q = searchEl.value.trim().toLowerCase();
    const filtered = allLogs.filter((l) => {
      if (m !== 'all' && l.menu !== m) return false;
      if (q) {
        const hay = `${l.invoice_no} ${l.reason} ${l.impact_summary} ${l.action}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    tableWrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Waktu</th>
            <th>Menu / Invoice</th>
            <th>Aksi</th>
            <th>Ringkasan Dampak &amp; Alasan</th>
            <th style="text-align:right;">Detail</th>
          </tr>
        </thead>
        <tbody>
          ${
            filtered.length === 0
              ? `<tr><td colspan="5" style="text-align:center; padding:26px;" class="text-muted">Tidak ada log perubahan yang cocok.</td></tr>`
              : filtered
                  .map(
                    (l) => `
                  <tr>
                    <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(l.created_at)}</td>
                    <td>
                      <span class="badge badge-neutral">${esc(menuLabel(l.menu))}</span>
                      ${l.invoice_no ? `<div class="mono fw-700" style="font-size:12px; margin-top:3px;">${esc(l.invoice_no)}</div>` : ''}
                    </td>
                    <td><span class="badge ${l.action === 'adjust' ? 'badge-info' : l.action === 'create' ? 'badge-success' : 'badge-warning'}">${esc(l.action)}</span></td>
                    <td>
                      <div style="font-size:13.5px;">${esc(l.impact_summary || '-')}</div>
                      ${l.reason ? `<div class="text-secondary" style="font-size:12px; margin-top:2px;"><strong>Alasan:</strong> ${esc(l.reason)}</div>` : ''}
                    </td>
                    <td style="text-align:right;">
                      <button class="btn btn-ghost btn-sm btn-log-diff" data-id="${l.id}" type="button">Nilai Lama/Baru</button>
                    </td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    `;

    tableWrap.querySelectorAll('.btn-log-diff').forEach((btn) => {
      const log = allLogs.find((x) => x.id === Number(btn.dataset.id));
      btn.addEventListener('click', () => {
        openModal({
          title: `Detail Audit Log #${log.id}`,
          size: 'md',
          bodyHtml: `
            <div class="summary-strip">
              <div class="summary-strip-item"><div class="label">Menu</div><div style="font-weight:700;">${esc(menuLabel(log.menu))}</div></div>
              <div class="summary-strip-item"><div class="label">Invoice</div><div class="mono fw-700">${esc(log.invoice_no || '-')}</div></div>
              <div class="summary-strip-item"><div class="label">Waktu</div><div style="font-size:13px;">${fmtDateTime(log.created_at)}</div></div>
            </div>
            <div class="field"><label>Alasan</label><div>${esc(log.reason || '-')}</div></div>
            <div class="grid-2">
              <div class="field"><label>Nilai Lama</label><div class="diff-json">${esc(log.old_value ? JSON.stringify(log.old_value, null, 2) : '(Baru dibuat — tidak ada nilai lama)')}</div></div>
              <div class="field"><label>Nilai Baru</label><div class="diff-json">${esc(log.new_value ? JSON.stringify(log.new_value, null, 2) : '-')}</div></div>
            </div>
          `,
        });
      });
    });
  }

  menuEl.addEventListener('change', renderLogs);
  searchEl.addEventListener('input', renderLogs);

  root.querySelectorAll('.btn-resolve-flag').forEach((btn) => {
    btn.addEventListener('click', () => {
      const flagId = Number(btn.dataset.id);
      const { dialog, close } = openModal({
        title: 'Selesaikan Flag Rekonsiliasi',
        size: 'sm',
        bodyHtml: `
          <div class="field">
            <label for="rf-note">Catatan Penyelesaian <span class="text-danger">*</span></label>
            <textarea id="rf-note" class="textarea" rows="3" placeholder="Jelaskan bagaimana selisih sudah diselesaikan atau disepakati"></textarea>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="rf-cancel" type="button">Batal</button><button class="btn btn-primary" id="rf-save" type="button">Tandai Selesai</button>`,
      });
      dialog.querySelector('#rf-cancel').addEventListener('click', close);
      dialog.querySelector('#rf-save').addEventListener('click', async () => {
        try {
          await api.post(`/api/reconciliation/${flagId}/resolve`, { note: dialog.querySelector('#rf-note').value.trim() });
          toast('Flag rekonsiliasi ditandai selesai & tercatat di log', 'success');
          close();
          await loadMeta();
          await renderAuditView(root, { loadMeta, navigate });
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-recon-pay').forEach((btn) => {
    btn.addEventListener('click', () => navigate('pembayaran', { txId: Number(btn.dataset.id) }));
  });
  root.querySelectorAll('.btn-recon-po').forEach((btn) => {
    btn.addEventListener('click', () => navigate('payout', { txId: Number(btn.dataset.id) }));
  });

  renderLogs();
}
