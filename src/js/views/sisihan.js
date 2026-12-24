import { api } from '../api.js';
import { esc, rp, fmtDate, fmtDateTime, nowDateTimeInput, toIsoFromLocal, parseIntInput } from '../format.js';
import { renderKpiCard, openModal, toast } from '../components.js';

export async function renderSisihanView(root, { state, loadMeta, navigate }) {
  const [sisRes, accRes] = await Promise.all([api.get('/api/sisihan/summary'), api.get('/api/accounts')]);
  const d = sisRes.data;
  const s = d.summary;
  const cats = d.categories || [];
  const withdrawals = d.withdrawals || [];
  const byTx = d.by_transaction || [];
  const accounts = (accRes.data || []).filter((a) => a.is_active);

  const hasRecon = cats.some((c) => c.needs_reconciliation || c.pending < 0);

  root.innerHTML = `
    <div class="section-stack">
      ${
        hasRecon
          ? `<div class="callout callout-warning">
              <span><strong>Perlu Rekonsiliasi Sisihan:</strong> Ada pos dengan nilai Pending minus atau berubah setelah pengambilan manual. Histori pengambilan tetap tersimpan utuh.</span>
            </div>`
          : ''
      }

      <div class="grid-kpi">
        ${renderKpiCard({
          label: 'Total Sisihan (7 Pos)',
          value: rp(s.total_sisihan),
          meta: `Profit total ${rp(s.total_profit)}`,
          emphasis: true,
        })}
        ${renderKpiCard({
          label: 'Laba Bersih',
          value: rp(s.laba_bersih),
          meta: `Transaksi − Biaya − Sisihan`,
          valueClass: s.laba_bersih < 0 ? 'text-danger' : 'text-success',
        })}
        ${renderKpiCard({
          label: 'Sudah Diambil',
          value: rp(s.total_diambil),
          meta: `${withdrawals.length} kali pengambilan manual`,
        })}
        ${renderKpiCard({
          label: 'Pending (Belum Diambil)',
          value: rp(s.total_pending),
          meta: 'Total Isian − Sudah Diambil',
          valueClass: s.total_pending < 0 ? 'text-danger' : 'text-success',
        })}
      </div>

      <!-- 7 Pos Sisihan Cards -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Status 7 Pos Sisihan</h2>
            <p class="card-subtitle">Berbagi (5%), Qurban (5%), Pendidikan (5%), Mudik (5%), Wisata (5%), Lainnya (5%), Dana Darurat (20%)</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-open-withdraw-modal" type="button">+ Pengambilan Manual</button>
        </div>
        <div class="card-body">
          <div class="grid-sisihan">
            ${cats
              .map((c) => {
                const pctUsed = c.total_isian > 0 ? Math.min(100, Math.round((c.sudah_diambil / c.total_isian) * 100)) : c.sudah_diambil > 0 ? 100 : 0;
                return `
                  <div class="pos-tile ${c.needs_reconciliation || c.pending < 0 ? 'recon' : ''}">
                    <div class="pos-tile-head">
                      <span class="pos-name">${esc(c.name)}</span>
                      <span class="pos-pct">${esc(c.percentage)}%</span>
                    </div>
                    <div class="pos-stats">
                      <div class="pos-stat-row">
                        <span class="text-muted">Total Isian</span>
                        <span class="mono fw-600">${rp(c.total_isian)}</span>
                      </div>
                      <div class="pos-stat-row">
                        <span class="text-muted">Sudah Diambil</span>
                        <span class="mono">${rp(c.sudah_diambil)}</span>
                      </div>
                      <div class="pos-stat-row" style="border-top:1px dashed var(--border); padding-top:4px; margin-top:2px;">
                        <span class="fw-700">Pending</span>
                        <span class="mono fw-700 ${c.pending < 0 ? 'text-danger' : 'text-success'}">${rp(c.pending)}</span>
                      </div>
                    </div>
                    <div class="pos-progress" title="Terpakai ${pctUsed}%">
                      <div class="pos-progress-bar" style="width:${pctUsed}%;"></div>
                    </div>
                    <button class="btn btn-secondary btn-sm btn-block btn-withdraw-pos" data-cat-id="${c.id}" type="button">Ambil ${esc(c.name)}</button>
                  </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>

      <!-- Riwayat Pengambilan Manual -->
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Riwayat Pengambilan Manual</h2>
              <p class="card-subtitle">Tidak memotong saldo rekening operasional tanpa konfirmasi</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Pos</th>
                  <th class="num">Nominal</th>
                  <th>Potong Kas</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                ${
                  withdrawals.length === 0
                    ? `<tr><td colspan="5" style="text-align:center; padding:24px;" class="text-muted">Belum ada pengambilan manual.</td></tr>`
                    : withdrawals
                        .map(
                          (w) => `
                        <tr>
                          <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(w.withdrawn_at)}</td>
                          <td><span class="badge badge-neutral">${esc(w.category_name)}</span></td>
                          <td class="num mono fw-700">${rp(w.amount)}</td>
                          <td>${w.deduct_main_account ? `<span class="badge badge-warning">${esc(w.account_name)}</span>` : `<span class="badge badge-success">Tidak</span>`}</td>
                          <td style="font-size:13px;">${esc(w.notes || '-')}</td>
                        </tr>`
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- Alokasi Per Invoice -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Alokasi &amp; Laba Bersih per Invoice</h2>
              <p class="card-subtitle">Klik "Hitung Ulang" bila konfigurasi persen berubah</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th class="num">Profit</th>
                  <th class="num">Total Sisihan</th>
                  <th class="num">Laba Bersih</th>
                  <th style="text-align:right;">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${
                  byTx.length === 0
                    ? `<tr><td colspan="5" style="text-align:center; padding:24px;" class="text-muted">Belum ada transaksi.</td></tr>`
                    : byTx
                        .map(
                          (t) => `
                        <tr>
                          <td>
                            <div class="mono fw-700">${esc(t.invoice_no)}</div>
                            <div class="text-muted" style="font-size:12px;">${fmtDate(t.transaction_date)} · ${esc(t.customer_name)}</div>
                          </td>
                          <td class="num mono">${rp(t.profit)}</td>
                          <td class="num mono fw-600">${rp(t.total_sisihan)}</td>
                          <td class="num mono fw-700 ${t.laba_bersih < 0 ? 'text-danger' : 'text-success'}">${rp(t.laba_bersih)}</td>
                          <td style="text-align:right;">
                            <button class="btn btn-ghost btn-sm btn-tx-sisihan-detail" data-id="${t.id}" type="button">Rincian</button>
                          </td>
                        </tr>`
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  function openWithdrawModal(preselectedCatId = null) {
    const selectedCat = cats.find((c) => c.id === preselectedCatId) || cats[0];
    const { dialog, close } = openModal({
      title: 'Catat Pengambilan Manual Sisihan',
      size: 'sm',
      bodyHtml: `
        <form id="withdraw-form" class="section-stack" style="gap:12px;">
          <div class="field">
            <label for="wd-cat">Pilih Pos Sisihan</label>
            <select id="wd-cat" class="select" required>
              ${cats
                .map(
                  (c) => `<option value="${c.id}" data-pending="${c.pending}" ${selectedCat && c.id === selectedCat.id ? 'selected' : ''}>${esc(c.name)} (Pending: ${rp(c.pending)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="wd-amount">Nominal Diambil</label>
            <div class="input-prefix-wrap">
              <span class="input-prefix">Rp</span>
              <input id="wd-amount" class="input input-mono" type="number" min="1000" step="1000" placeholder="50000" required />
            </div>
            <span class="hint" id="wd-pending-hint">Pending saat ini: ${rp(selectedCat?.pending ?? 0)}</span>
          </div>
          <div class="field">
            <label for="wd-at">Waktu Pengambilan</label>
            <input id="wd-at" class="input" type="datetime-local" value="${nowDateTimeInput()}" required />
          </div>
          <div class="field">
            <label for="wd-notes">Catatan</label>
            <input id="wd-notes" class="input" placeholder="Contoh: Pengambilan sebagian untuk kebutuhan Mudik" />
          </div>
          <label class="checkbox-card" for="wd-deduct">
            <input id="wd-deduct" type="checkbox" />
            <div>
              <div class="fw-700" style="font-size:13.5px;">Potong saldo rekening operasional</div>
              <div class="text-muted" style="font-size:12px;">Nonaktif secara default. Centang hanya jika benar-benar menarik uang keluar dari BCA / BPD Bali / Tunai.</div>
            </div>
          </label>
          <div class="field" id="wd-account-wrap" hidden>
            <label for="wd-account">Pilih Rekening Operasional</label>
            <select id="wd-account" class="select">
              ${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (Saldo: ${rp(a.balance)})</option>`).join('')}
            </select>
          </div>
          <div id="wd-warning" class="callout callout-warning" hidden></div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" type="button" id="wd-cancel">Batal</button>
        <button class="btn btn-primary" type="button" id="wd-submit">Catat Pengambilan</button>
      `,
    });

    const catEl = dialog.querySelector('#wd-cat');
    const amtEl = dialog.querySelector('#wd-amount');
    const deductEl = dialog.querySelector('#wd-deduct');
    const accWrap = dialog.querySelector('#wd-account-wrap');
    const hintEl = dialog.querySelector('#wd-pending-hint');
    const warnEl = dialog.querySelector('#wd-warning');

    function checkPending() {
      const pending = Number(catEl.selectedOptions[0]?.dataset.pending || 0);
      const amt = parseIntInput(amtEl.value);
      hintEl.textContent = `Pending saat ini: ${rp(pending)} → sisa setelah ambil: ${rp(pending - amt)}`;
      if (amt > pending && amt > 0) {
        warnEl.hidden = false;
        warnEl.innerHTML = `<span>Nominal melebihi Pending pos ini. Jika dilanjutkan, pos akan berstatus <strong>perlu rekonsiliasi</strong>.</span>`;
      } else {
        warnEl.hidden = true;
      }
    }

    catEl.addEventListener('change', checkPending);
    amtEl.addEventListener('input', checkPending);
    deductEl.addEventListener('change', () => {
      accWrap.hidden = !deductEl.checked;
    });
    dialog.querySelector('#wd-cancel').addEventListener('click', close);

    dialog.querySelector('#wd-submit').addEventListener('click', async () => {
      const payload = {
        category_id: Number(catEl.value),
        amount: parseIntInput(amtEl.value),
        withdrawn_at: toIsoFromLocal(dialog.querySelector('#wd-at').value),
        notes: dialog.querySelector('#wd-notes').value.trim(),
        deduct_main_account: deductEl.checked,
        account_id: deductEl.checked ? Number(dialog.querySelector('#wd-account').value) : null,
      };
      if (payload.amount <= 0) {
        toast('Nominal pengambilan harus lebih dari Rp 0', 'error');
        return;
      }
      try {
        await api.post('/api/sisihan/withdrawals', payload);
        toast('Pengambilan manual berhasil dicatat', 'success');
        close();
        await loadMeta();
        await renderSisihanView(root, { state, loadMeta, navigate });
      } catch (err) {
        if (err.payload?.needs_confirm) {
          if (confirm(`${err.message}\n\nTetap lanjutkan pengambilan dan tandai untuk rekonsiliasi?`)) {
            await api.post('/api/sisihan/withdrawals', { ...payload, confirm_overdraft: true });
            toast('Pengambilan dicatat (pos ditandai perlu rekonsiliasi)', 'warning');
            close();
            await loadMeta();
            await renderSisihanView(root, { state, loadMeta, navigate });
          }
        } else {
          toast(err.message, 'error');
        }
      }
    });
  }

  async function openTxSisihanDetail(txId) {
    const { data: tx } = await api.get(`/api/transactions/${txId}`);
    const { dialog, close } = openModal({
      title: `Rincian Sisihan — ${tx.invoice_no}`,
      size: 'md',
      bodyHtml: `
        <div class="summary-strip">
          <div class="summary-strip-item">
            <div class="label">Profit</div>
            <div class="val">${rp(tx.profit)}</div>
          </div>
          <div class="summary-strip-item">
            <div class="label">Total Sisihan</div>
            <div class="val">${rp(tx.total_sisihan)}</div>
          </div>
          <div class="summary-strip-item">
            <div class="label">Laba Bersih</div>
            <div class="val text-success">${rp(tx.net_profit)}</div>
          </div>
        </div>
        ${
          tx.sisihan_allocations.length === 0
            ? `<div class="callout callout-info"><span>Biaya invoice ini belum disimpan. Simpan Biaya terlebih dahulu untuk menghitung alokasi 7 pos sisihan.</span></div>`
            : `<div class="table-wrap" style="border:1px solid var(--border); border-radius:var(--radius-sm);">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Pos</th>
                      <th class="num">%</th>
                      <th class="num">Basis Profit</th>
                      <th class="num">Alokasi</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${tx.sisihan_allocations
                      .map(
                        (a) => `
                      <tr>
                        <td class="fw-600">${esc(a.category_name)} ${a.needs_reconciliation ? '<span class="badge badge-warning">Cek</span>' : ''}</td>
                        <td class="num mono">${esc(a.percentage)}%</td>
                        <td class="num mono">${rp(a.basis_profit)}</td>
                        <td class="num mono fw-700">${rp(a.allocated_amount)}</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
        <div class="field">
          <label for="sis-recalc-reason">Alasan Hitung Ulang (jika ada perubahan profit/persentase)</label>
          <input id="sis-recalc-reason" class="input" placeholder="Wajib diisi jika klik Hitung Ulang" />
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" id="sis-goto-biaya" type="button">Buka Biaya</button>
        <button class="btn btn-warning" id="sis-recalc-btn" type="button">Hitung Ulang Sisihan</button>
        <button class="btn btn-primary" id="sis-det-close" type="button">Tutup</button>
      `,
    });

    dialog.querySelector('#sis-det-close').addEventListener('click', close);
    dialog.querySelector('#sis-goto-biaya').addEventListener('click', () => { close(); navigate('biaya', { txId }); });
    dialog.querySelector('#sis-recalc-btn').addEventListener('click', async () => {
      const reason = dialog.querySelector('#sis-recalc-reason').value.trim();
      if (!reason) {
        toast('Isi alasan terlebih dahulu sebelum hitung ulang sisihan', 'error');
        return;
      }
      try {
        await api.post(`/api/sisihan/transactions/${txId}/recalculate`, { reason });
        toast('Alokasi sisihan dihitung ulang & dicatat sebagai koreksi', 'success');
        close();
        await loadMeta();
        await renderSisihanView(root, { state, loadMeta, navigate });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  root.querySelector('#btn-open-withdraw-modal').addEventListener('click', () => openWithdrawModal(null));
  root.querySelectorAll('.btn-withdraw-pos').forEach((btn) => {
    btn.addEventListener('click', () => openWithdrawModal(Number(btn.dataset.catId)));
  });
  root.querySelectorAll('.btn-tx-sisihan-detail').forEach((btn) => {
    btn.addEventListener('click', () => openTxSisihanDetail(Number(btn.dataset.id)));
  });
}
