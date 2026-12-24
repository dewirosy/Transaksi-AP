import { api } from '../api.js';
import {
  esc,
  rp,
  fmtDateTime,
  nowDateTimeInput,
  toIsoFromLocal,
  parseIntInput,
  mutationCategoryLabel,
} from '../format.js';
import { renderKpiCard, openModal, toast } from '../components.js';

export async function renderMutationsView(root, { state, loadMeta }) {
  let activeTab = ['utama', 'sisihan', 'sablon'].includes(state.subTab) ? state.subTab : 'utama';
  let mainAccountFilter = 'all';
  let mainOnlyAdjust = false;
  let sisihanCatFilter = 'all';

  root.innerHTML = `
    <div class="section-stack">
      <div class="toolbar">
        <div class="tabs" role="tablist">
          <button class="tab-btn ${activeTab === 'utama' ? 'active' : ''}" data-tab="utama" type="button">Mutasi Utama</button>
          <button class="tab-btn ${activeTab === 'sisihan' ? 'active' : ''}" data-tab="sisihan" type="button">Mutasi Sisihan</button>
          <button class="tab-btn ${activeTab === 'sablon' ? 'active' : ''}" data-tab="sablon" type="button">Mutasi Sablon</button>
        </div>
      </div>
      <div id="mutasi-tab-root"></div>
    </div>
  `;

  const tabRoot = root.querySelector('#mutasi-tab-root');

  async function renderTab() {
    state.subTab = activeTab;
    root.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
    tabRoot.innerHTML = `<div class="card"><div class="card-body"><div class="loading-state" style="padding:20px;"><div class="spinner"></div></div></div></div>`;

    if (activeTab === 'utama') await renderMain();
    else if (activeTab === 'sisihan') await renderSisihan();
    else await renderSablon();
  }

  // -------- 1. MUTASI UTAMA --------
  async function renderMain() {
    const qs = `?account_id=${mainAccountFilter}&only_adjustments=${mainOnlyAdjust ? '1' : '0'}`;
    const { data } = await api.get(`/api/mutations/main${qs}`);
    const accounts = data.accounts || [];
    const rows = data.rows || [];

    tabRoot.innerHTML = `
      <div class="section-stack">
        <div class="grid-3">
          ${accounts
            .map((a) =>
              renderKpiCard({
                label: `Saldo ${a.name}`,
                value: rp(a.balance),
                meta: `Awal ${rp(a.opening_balance)} · +${rp(a.total_in)} / −${rp(a.total_out)}`,
                emphasis: String(mainAccountFilter) === String(a.id),
              })
            )
            .join('')}
        </div>

        <div class="card">
          <div class="card-header">
            <div class="chip-row">
              <button class="chip ${mainAccountFilter === 'all' ? 'active' : ''}" data-acc="all" type="button">Semua Rekening</button>
              ${accounts
                .map(
                  (a) =>
                    `<button class="chip ${String(mainAccountFilter) === String(a.id) ? 'active' : ''}" data-acc="${a.id}" type="button">${esc(a.name)}</button>`
                )
                .join('')}
              <label style="display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:600; margin-left:6px; cursor:pointer;">
                <input type="checkbox" id="chk-only-adj" ${mainOnlyAdjust ? 'checked' : ''} style="width:17px; height:17px; accent-color:var(--primary);" />
                <span>Hanya Baris Koreksi</span>
              </label>
            </div>
            <button class="btn btn-secondary btn-sm" id="btn-add-main-adj" type="button">+ Penyesuaian / Kas Manual</button>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Rekening</th>
                  <th>Jenis / Referensi</th>
                  <th>Keterangan</th>
                  <th class="num">Masuk</th>
                  <th class="num">Keluar</th>
                  <th class="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length === 0
                    ? `<tr><td colspan="7" style="text-align:center; padding:26px;" class="text-muted">Belum ada baris mutasi pada filter ini.</td></tr>`
                    : rows
                        .map(
                          (r) => `
                        <tr class="${r.is_adjustment ? 'is-adjustment' : ''}">
                          <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(r.mutated_at)}</td>
                          <td><span class="badge badge-neutral">${esc(r.account_name)}</span></td>
                          <td>
                            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                              <span style="font-weight:600; font-size:13px;">${esc(mutationCategoryLabel(r.category))}</span>
                              ${r.is_adjustment ? `<span class="badge badge-info">Koreksi</span>` : ''}
                            </div>
                            ${r.invoice_no ? `<div class="mono text-muted" style="font-size:11.5px;">${esc(r.invoice_no)}</div>` : ''}
                          </td>
                          <td>
                            <div style="font-size:13px;">${esc(r.description)}</div>
                            ${r.adjustment_reason ? `<div class="text-info" style="font-size:12px;">Alasan: ${esc(r.adjustment_reason)}</div>` : ''}
                          </td>
                          <td class="num mono text-success fw-600">${r.direction === 'in' ? rp(r.amount) : '-'}</td>
                          <td class="num mono text-danger fw-600">${r.direction === 'out' ? rp(r.amount) : '-'}</td>
                          <td class="num mono fw-700">${rp(r.running_balance)}</td>
                        </tr>`
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    tabRoot.querySelectorAll('.chip[data-acc]').forEach((chip) => {
      chip.addEventListener('click', () => {
        mainAccountFilter = chip.dataset.acc;
        renderMain();
      });
    });
    tabRoot.querySelector('#chk-only-adj').addEventListener('change', (e) => {
      mainOnlyAdjust = e.target.checked;
      renderMain();
    });
    tabRoot.querySelector('#btn-add-main-adj').addEventListener('click', () => openMainAdjModal(accounts));
  }

  function openMainAdjModal(accounts) {
    const { dialog, close } = openModal({
      title: 'Tambah Baris Penyesuaian / Kas Manual',
      size: 'sm',
      bodyHtml: `
        <form class="section-stack" style="gap:12px;">
          <div class="callout callout-info"><span>Mutasi bersifat <strong>append-only</strong>. Tidak ada baris lama yang dihapus diam-diam; setiap koreksi dicatat sebagai baris penyesuaian baru.</span></div>
          <div class="form-grid">
            <div class="field">
              <label for="ma-acc">Rekening</label>
              <select id="ma-acc" class="select">${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label for="ma-dir">Arah</label>
              <select id="ma-dir" class="select">
                <option value="in">Uang Masuk (+)</option>
                <option value="out">Uang Keluar (−)</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="ma-amt">Nominal</label>
            <div class="input-prefix-wrap"><span class="input-prefix">Rp</span><input id="ma-amt" class="input input-mono" type="number" min="1000" step="1000" required /></div>
          </div>
          <div class="field">
            <label for="ma-desc">Keterangan</label>
            <input id="ma-desc" class="input" placeholder="Contoh: Koreksi selisih admin bank BCA" required />
          </div>
          <div class="field">
            <label for="ma-reason">Alasan Wajib <span class="text-danger">*</span></label>
            <textarea id="ma-reason" class="textarea" rows="2" placeholder="Alasan pencatatan / koreksi untuk Audit Log" required></textarea>
          </div>
          <div class="field">
            <label for="ma-at">Waktu</label>
            <input id="ma-at" class="input" type="datetime-local" value="${nowDateTimeInput()}" />
          </div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" id="ma-cancel" type="button">Batal</button>
        <button class="btn btn-primary" id="ma-save" type="button">Simpan Penyesuaian</button>
      `,
    });

    dialog.querySelector('#ma-cancel').addEventListener('click', close);
    dialog.querySelector('#ma-save').addEventListener('click', async () => {
      const payload = {
        account_id: Number(dialog.querySelector('#ma-acc').value),
        direction: dialog.querySelector('#ma-dir').value,
        amount: parseIntInput(dialog.querySelector('#ma-amt').value),
        description: dialog.querySelector('#ma-desc').value.trim(),
        reason: dialog.querySelector('#ma-reason').value.trim(),
        mutated_at: toIsoFromLocal(dialog.querySelector('#ma-at').value),
        is_adjustment: true,
      };
      try {
        await api.post('/api/mutations/main/adjustment', payload);
        toast('Baris penyesuaian tersimpan & tercatat di Audit Log', 'success');
        close();
        await loadMeta();
        await renderMain();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  // -------- 2. MUTASI SISIHAN --------
  async function renderSisihan() {
    const { data } = await api.get(`/api/mutations/sisihan?category_id=${sisihanCatFilter}`);
    const cats = data.categories || [];
    const rows = data.rows || [];

    tabRoot.innerHTML = `
      <div class="section-stack">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Rekap 7 Pos Sisihan</h2>
              <p class="card-subtitle">Total isian, sudah diambil, dan pending saat ini</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Pos</th>
                  <th class="num">%</th>
                  <th class="num">Total Isian</th>
                  <th class="num">Sudah Diambil</th>
                  <th class="num">Pending</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${cats
                  .map(
                    (c) => `
                  <tr>
                    <td class="fw-700">${esc(c.name)}</td>
                    <td class="num mono">${esc(c.percentage)}%</td>
                    <td class="num mono">${rp(c.total_isian)}</td>
                    <td class="num mono">${rp(c.sudah_diambil)}</td>
                    <td class="num mono fw-700 ${c.pending < 0 ? 'text-danger' : 'text-success'}">${rp(c.pending)}</td>
                    <td>${c.needs_reconciliation || c.pending < 0 ? '<span class="badge badge-warning">Perlu Rekonsiliasi</span>' : '<span class="badge badge-success">Normal</span>'}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="chip-row">
              <button class="chip ${sisihanCatFilter === 'all' ? 'active' : ''}" data-cat="all" type="button">Semua Pos</button>
              ${cats
                .map(
                  (c) =>
                    `<button class="chip ${String(sisihanCatFilter) === String(c.id) ? 'active' : ''}" data-cat="${c.id}" type="button">${esc(c.name)}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Pos</th>
                  <th>Jenis</th>
                  <th>Keterangan</th>
                  <th class="num">Masuk</th>
                  <th class="num">Keluar</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length === 0
                    ? `<tr><td colspan="6" style="text-align:center; padding:26px;" class="text-muted">Belum ada mutasi sisihan.</td></tr>`
                    : rows
                        .map(
                          (r) => `
                        <tr class="${r.is_adjustment ? 'is-adjustment' : ''}">
                          <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(r.mutated_at)}</td>
                          <td><span class="badge badge-neutral">${esc(r.category_name)}</span></td>
                          <td>
                            <span style="font-weight:600; font-size:13px;">${esc(mutationCategoryLabel(r.category))}</span>
                            ${r.is_adjustment ? ' <span class="badge badge-info">Koreksi</span>' : ''}
                          </td>
                          <td>
                            <div>${esc(r.description)}</div>
                            ${r.adjustment_reason ? `<div class="text-info" style="font-size:12px;">Alasan: ${esc(r.adjustment_reason)}</div>` : ''}
                          </td>
                          <td class="num mono text-success fw-600">${r.direction === 'in' ? rp(r.amount) : '-'}</td>
                          <td class="num mono text-danger fw-600">${r.direction === 'out' ? rp(r.amount) : '-'}</td>
                        </tr>`
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    tabRoot.querySelectorAll('.chip[data-cat]').forEach((chip) => {
      chip.addEventListener('click', () => {
        sisihanCatFilter = chip.dataset.cat;
        renderSisihan();
      });
    });
  }

  // -------- 3. MUTASI SABLON --------
  async function renderSablon() {
    const [sabRes, accRes] = await Promise.all([api.get('/api/mutations/sablon'), api.get('/api/accounts')]);
    const d = sabRes.data;
    const accounts = (accRes.data || []).filter((a) => a.is_active);
    const rows = d.rows || [];
    const expenses = d.expenses || [];

    tabRoot.innerHTML = `
      <div class="section-stack">
        ${
          d.is_minus
            ? `<div class="callout callout-danger">
                <span><strong>PERINGATAN SALDO MINUS:</strong> Saldo Mutasi Sablon saat ini <strong>${rp(d.balance)}</strong>! Total belanja workshop melebihi alokasi Biaya Sablon yang masuk.</span>
              </div>`
            : ''
        }

        <div class="grid-3">
          ${renderKpiCard({
            label: 'Total Alokasi Masuk (Biaya Sablon)',
            value: rp(d.total_in),
            meta: 'Dari transaksi yang sudah diisi Biaya Sablon',
          })}
          ${renderKpiCard({
            label: 'Total Belanja Workshop',
            value: rp(d.total_out),
            meta: `${expenses.length} nota belanja workshop`,
          })}
          ${renderKpiCard({
            label: 'Saldo Mutasi Sablon',
            value: rp(d.balance),
            meta: d.is_minus ? 'PERHATIAN: Saldo minus!' : 'Tersedia untuk belanja workshop',
            alertMinus: d.is_minus,
            valueClass: d.is_minus ? 'text-danger' : 'text-success',
          })}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Buku Mutasi Sablon</h2>
              <p class="card-subtitle">Masuk dari alokasi Biaya Sablon, keluar dari belanja workshop sablon</p>
            </div>
            <button class="btn btn-primary btn-sm" id="btn-add-sablon-exp" type="button">+ Catat Belanja Workshop</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Jenis / Referensi</th>
                  <th>Keterangan</th>
                  <th class="num">Masuk</th>
                  <th class="num">Keluar</th>
                  <th class="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length === 0
                    ? `<tr><td colspan="6" style="text-align:center; padding:26px;" class="text-muted">Belum ada mutasi sablon.</td></tr>`
                    : rows
                        .map(
                          (r) => `
                        <tr class="${r.is_adjustment ? 'is-adjustment' : ''}">
                          <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(r.mutated_at)}</td>
                          <td>
                            <span style="font-weight:600; font-size:13px;">${esc(mutationCategoryLabel(r.category))}</span>
                            ${r.is_adjustment ? ' <span class="badge badge-info">Koreksi</span>' : ''}
                            ${r.invoice_no ? `<div class="mono text-muted" style="font-size:11.5px;">${esc(r.invoice_no)}</div>` : ''}
                          </td>
                          <td>
                            <div>${esc(r.description)}</div>
                            ${r.adjustment_reason ? `<div class="text-info" style="font-size:12px;">Alasan: ${esc(r.adjustment_reason)}</div>` : ''}
                          </td>
                          <td class="num mono text-success fw-600">${r.direction === 'in' ? rp(r.amount) : '-'}</td>
                          <td class="num mono text-danger fw-600">${r.direction === 'out' ? rp(r.amount) : '-'}</td>
                          <td class="num mono fw-700 ${r.running_balance < 0 ? 'text-danger' : ''}">${rp(r.running_balance)}</td>
                        </tr>`
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Daftar Belanja Workshop Sablon</h2>
              <p class="card-subtitle">Koreksi nominal akan menambah baris penyesuaian (tanpa hapus diam-diam)</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Nama Belanja</th>
                  <th>Kategori</th>
                  <th>Sumber Kas</th>
                  <th class="num">Nominal</th>
                  <th style="text-align:right;">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${
                  expenses.length === 0
                    ? `<tr><td colspan="6" style="text-align:center; padding:24px;" class="text-muted">Belum ada belanja workshop.</td></tr>`
                    : expenses
                        .map(
                          (e) => `
                        <tr>
                          <td class="nowrap" style="font-size:12.5px;">${fmtDateTime(e.spent_at)}</td>
                          <td>
                            <div class="fw-600">${esc(e.title)}</div>
                            <div class="text-muted" style="font-size:12px;">${esc(e.notes || '')}</div>
                          </td>
                          <td><span class="badge badge-sablon">${esc(e.category)}</span></td>
                          <td>${e.deduct_main_account ? `<span class="badge badge-neutral">${esc(e.account_name)}</span>` : '<span class="text-muted">Terpisah</span>'}</td>
                          <td class="num mono fw-700">${rp(e.amount)}</td>
                          <td style="text-align:right;">
                            <button class="btn btn-secondary btn-sm btn-edit-exp" data-id="${e.id}" type="button">Koreksi</button>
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
    `;

    tabRoot.querySelector('#btn-add-sablon-exp').addEventListener('click', () => openExpenseModal(null, accounts, d.balance));
    tabRoot.querySelectorAll('.btn-edit-exp').forEach((btn) => {
      const exp = expenses.find((e) => e.id === Number(btn.dataset.id));
      btn.addEventListener('click', () => openExpenseModal(exp, accounts, d.balance));
    });
  }

  function openExpenseModal(existing, accounts, currentSablonBal) {
    const isEdit = Boolean(existing);
    const { dialog, close } = openModal({
      title: isEdit ? `Koreksi Belanja Workshop` : 'Catat Belanja Workshop Sablon',
      size: 'sm',
      bodyHtml: `
        <form class="section-stack" style="gap:12px;">
          <div class="field">
            <label for="exp-title">Nama Belanja</label>
            <input id="exp-title" class="input" value="${esc(existing?.title || '')}" placeholder="Tinta plastisol, obat afdruk, rakel, screen..." required />
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="exp-cat">Kategori</label>
              <select id="exp-cat" class="select">
                ${['Bahan Sablon', 'Peralatan Screen', 'Upah Borongan', 'Perawatan Workshop', 'Lainnya']
                  .map((c) => `<option value="${c}" ${(existing?.category || 'Bahan Sablon') === c ? 'selected' : ''}>${c}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label for="exp-amt">Nominal</label>
              <div class="input-prefix-wrap"><span class="input-prefix">Rp</span><input id="exp-amt" class="input input-mono" type="number" min="0" step="1000" value="${existing?.amount ?? ''}" required /></div>
            </div>
          </div>
          ${
            !isEdit
              ? `
            <div class="field">
              <label for="exp-at">Waktu Belanja</label>
              <input id="exp-at" class="input" type="datetime-local" value="${nowDateTimeInput()}" />
            </div>
            <label class="checkbox-card" for="exp-deduct">
              <input id="exp-deduct" type="checkbox" checked />
              <div>
                <div class="fw-700" style="font-size:13.5px;">Potong juga dari rekening operasional</div>
                <div class="text-muted" style="font-size:12px;">Centang jika dibayar langsung dari BCA / BPD Bali / Tunai.</div>
              </div>
            </label>
            <div class="field" id="exp-acc-wrap">
              <label for="exp-acc">Rekening Sumber</label>
              <select id="exp-acc" class="select">${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${rp(a.balance)})</option>`).join('')}</select>
            </div>`
              : `<div class="field">
                  <label for="exp-reason">Alasan Koreksi <span class="text-danger">*</span></label>
                  <textarea id="exp-reason" class="textarea" rows="2" placeholder="Wajib diisi saat mengoreksi belanja workshop" required></textarea>
                </div>`
          }
          <div class="field">
            <label for="exp-notes">Catatan</label>
            <input id="exp-notes" class="input" value="${esc(existing?.notes || '')}" placeholder="Nama toko, no. nota..." />
          </div>
          <div id="exp-warn" class="callout callout-danger" hidden></div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" id="exp-cancel" type="button">Batal</button>
        <button class="btn btn-primary" id="exp-save" type="button">${isEdit ? 'Simpan Koreksi' : 'Simpan Belanja'}</button>
      `,
    });

    const amtEl = dialog.querySelector('#exp-amt');
    const warnEl = dialog.querySelector('#exp-warn');
    const dedEl = dialog.querySelector('#exp-deduct');
    const accWrap = dialog.querySelector('#exp-acc-wrap');

    dedEl?.addEventListener('change', () => { accWrap.hidden = !dedEl.checked; });

    amtEl.addEventListener('input', () => {
      const val = parseIntInput(amtEl.value);
      const proj = isEdit ? currentSablonBal - (val - existing.amount) : currentSablonBal - val;
      if (proj < 0) {
        warnEl.hidden = false;
        warnEl.innerHTML = `<span><strong>PERINGATAN SALDO MINUS:</strong> Saldo Mutasi Sablon akan menjadi <strong>${rp(proj)}</strong>.</span>`;
      } else {
        warnEl.hidden = true;
      }
    });

    dialog.querySelector('#exp-cancel').addEventListener('click', close);
    dialog.querySelector('#exp-save').addEventListener('click', async () => {
      if (!isEdit) {
        const payload = {
          title: dialog.querySelector('#exp-title').value.trim(),
          category: dialog.querySelector('#exp-cat').value,
          amount: parseIntInput(amtEl.value),
          spent_at: toIsoFromLocal(dialog.querySelector('#exp-at').value),
          deduct_main_account: dedEl.checked,
          account_id: dedEl.checked ? Number(dialog.querySelector('#exp-acc').value) : null,
          notes: dialog.querySelector('#exp-notes').value.trim(),
        };
        try {
          await api.post('/api/mutations/sablon/expenses', payload);
          toast('Belanja workshop berhasil dicatat di Mutasi Sablon', 'success');
          close();
          await loadMeta();
          await renderSablon();
        } catch (err) {
          if (err.payload?.needs_confirm) {
            if (confirm(`${err.message}\n\nTetap catat belanja ini?`)) {
              await api.post('/api/mutations/sablon/expenses', { ...payload, confirm_minus: true });
              toast('Belanja dicatat (PERINGATAN: saldo Mutasi Sablon minus)', 'warning', 4500);
              close();
              await loadMeta();
              await renderSablon();
            }
          } else {
            toast(err.message, 'error');
          }
        }
      } else {
        const reason = dialog.querySelector('#exp-reason').value.trim();
        if (!reason) {
          toast('Alasan koreksi wajib diisi', 'error');
          return;
        }
        try {
          await api.put(`/api/mutations/sablon/expenses/${existing.id}`, {
            title: dialog.querySelector('#exp-title').value.trim(),
            amount: parseIntInput(amtEl.value),
            notes: dialog.querySelector('#exp-notes').value.trim(),
            reason,
          });
          toast('Koreksi belanja disimpan sebagai baris penyesuaian', 'success');
          close();
          await loadMeta();
          await renderSablon();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  root.querySelectorAll('.tab-btn').forEach((b) => {
    b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      renderTab();
    });
  });

  await renderTab();
}
