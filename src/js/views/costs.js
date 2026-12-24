import { api } from '../api.js';
import { esc, rp, num, fmtDate, parseIntInput } from '../format.js';
import { openImpactConfirmModal, toast, renderEmptyState } from '../components.js';

export async function renderCostsView(root, { state, loadMeta }) {
  const [txListRes, accRes, sablonRes] = await Promise.all([
    api.get('/api/transactions'),
    api.get('/api/accounts'),
    api.get('/api/mutations/sablon'),
  ]);
  const txs = txListRes.data || [];
  const accounts = (accRes.data || []).filter((a) => a.is_active);
  const sablonBal = sablonRes.data || { balance: 0, total_in: 0, total_out: 0 };

  if (txs.length === 0) {
    root.innerHTML = `<div class="card">${renderEmptyState('Belum ada transaksi', 'Buat transaksi terlebih dahulu sebelum mencatat HPP, Biaya Sablon, dan biaya operasional.')}</div>`;
    return;
  }

  let selectedId = state.selectedTxId && txs.some((t) => t.id === state.selectedTxId) ? state.selectedTxId : txs[0].id;
  state.selectedTxId = null;

  root.innerHTML = `
    <div class="section-stack">
      <div class="callout ${sablonBal.balance < 0 ? 'callout-danger' : 'callout-info'}">
        <div style="flex:1;">
          <strong>Saldo Mutasi Sablon Saat Ini: <span class="mono">${rp(sablonBal.balance)}</span></strong>
          <span> — Komponen <strong>Biaya Sablon</strong> dipisahkan otomatis ke Mutasi Sablon (tidak digabung dengan Mutasi Utama).</span>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Pilih Invoice untuk Input / Edit Biaya</h2>
            <p class="card-subtitle">Rumus: Total Biaya = Barang + Sablon + Ongkir + Tetap + Lainnya · Profit = Total Transaksi − Total Biaya</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Tanggal</th>
                <th>Pemesan</th>
                <th class="num">Total Transaksi</th>
                <th class="num">Biaya Barang</th>
                <th class="num">Sablon</th>
                <th class="num">Total Biaya</th>
                <th class="num">Profit</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${txs
                .map(
                  (t) => `
                <tr class="cost-select-row" data-id="${t.id}" style="cursor:pointer; ${t.id === selectedId ? 'background:var(--primary-soft);' : ''}">
                  <td class="mono fw-700">${esc(t.invoice_no)}</td>
                  <td class="nowrap">${fmtDate(t.transaction_date)}</td>
                  <td>${esc(t.customer_name)}</td>
                  <td class="num mono">${rp(t.total_amount)}</td>
                  <td class="num mono">${rp(t.total_goods_cost)}</td>
                  <td class="num mono" style="color:var(--sablon);">${rp(t.sablon_cost)}</td>
                  <td class="num mono fw-600">${rp(t.total_cost)}</td>
                  <td class="num mono fw-700 ${t.profit < 0 ? 'text-danger' : 'text-success'}">${t.has_saved_cost ? rp(t.profit) : '<span class="text-muted">Belum disimpan</span>'}</td>
                  <td style="text-align:right;">
                    <button class="btn ${t.id === selectedId ? 'btn-primary' : 'btn-secondary'} btn-sm cost-open-btn" data-id="${t.id}" type="button">Atur</button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div id="cost-detail-panel"></div>
    </div>
  `;

  const panel = root.querySelector('#cost-detail-panel');

  async function loadDetail(txId) {
    selectedId = txId;
    panel.innerHTML = `<div class="card"><div class="card-body"><div class="loading-state" style="padding:20px;"><div class="spinner"></div></div></div></div>`;

    const { data: tx } = await api.get(`/api/transactions/${txId}`);
    const c = tx.cost;
    const isEdit = Boolean(c);
    const trackDefault = isEdit ? Number(c.track_non_sablon_in_main) === 1 : true;
    const accDefault = c?.non_sablon_account_id || accounts[0]?.id || '';

    panel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Rincian Biaya — <span class="mono">${esc(tx.invoice_no)}</span></h2>
            <p class="card-subtitle">${esc(tx.customer_name)} · Nilai Transaksi ${rp(tx.total_amount)} (${num(tx.total_qty)} pcs)</p>
          </div>
          ${isEdit ? `<span class="badge badge-info">Sudah Tersimpan (Edit Wajib Alasan)</span>` : `<span class="badge badge-warning">Belum Disimpan</span>`}
        </div>
        <div class="card-body">
          <form id="cost-form" class="section-stack">
            <div>
              <h3 class="card-title" style="margin-bottom:8px;">1. HPP Barang (Referensi Read-Only dari Transaksi)</h3>
              <div class="table-wrap" style="border:1px solid var(--border); border-radius:var(--radius-sm);">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Item Pesanan</th>
                      <th class="num">Qty</th>
                      <th class="num">Harga Jual</th>
                      <th style="width:200px; text-align:right;">HPP Satuan (Input)</th>
                      <th class="num">Total Biaya Barang</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${tx.items
                      .map(
                        (it) => `
                      <tr>
                        <td>
                          <div class="fw-600">${esc(it.item_name)}</div>
                          <div class="text-muted" style="font-size:12px;">${esc(it.item_code || '-')} · ${esc(it.category || '-')}</div>
                        </td>
                        <td class="num mono">${num(it.qty)}</td>
                        <td class="num mono text-muted">${rp(it.unit_price)}</td>
                        <td>
                          <div class="input-prefix-wrap">
                            <span class="input-prefix">Rp</span>
                            <input class="input input-mono cost-hpp-input" style="min-height:40px; text-align:right;" type="number" min="0" step="500" data-id="${it.id}" data-qty="${it.qty}" value="${it.hpp_unit}" />
                          </div>
                        </td>
                        <td class="num mono fw-700" id="cost-item-total-${it.id}">${rp(it.qty * it.hpp_unit)}</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 class="card-title" style="margin-bottom:8px;">2. Komponen Biaya Tambahan</h3>
              <div class="form-grid">
                <div class="field">
                  <label for="cost-sablon">Biaya Sablon <span class="badge badge-sablon">Masuk Mutasi Sablon</span></label>
                  <div class="input-prefix-wrap">
                    <span class="input-prefix">Rp</span>
                    <input id="cost-sablon" class="input input-mono" type="number" min="0" step="1000" value="${c?.sablon_cost ?? 0}" />
                  </div>
                  <span class="hint">Dipisah dari Mutasi Utama untuk anggaran &amp; belanja workshop sablon.</span>
                </div>
                <div class="field">
                  <label for="cost-shipping">Ongkir</label>
                  <div class="input-prefix-wrap">
                    <span class="input-prefix">Rp</span>
                    <input id="cost-shipping" class="input input-mono" type="number" min="0" step="1000" value="${c?.shipping_cost ?? 0}" />
                  </div>
                </div>
                <div class="field">
                  <label for="cost-fixed">Biaya Tetap</label>
                  <div class="input-prefix-wrap">
                    <span class="input-prefix">Rp</span>
                    <input id="cost-fixed" class="input input-mono" type="number" min="0" step="1000" value="${c?.fixed_cost ?? 0}" />
                  </div>
                </div>
                <div class="field">
                  <label for="cost-other">Biaya Lainnya</label>
                  <div class="input-prefix-wrap">
                    <span class="input-prefix">Rp</span>
                    <input id="cost-other" class="input input-mono" type="number" min="0" step="1000" value="${c?.other_cost ?? 0}" />
                  </div>
                </div>
              </div>
            </div>

            <div class="form-grid">
              <label class="checkbox-card" for="cost-track-main">
                <input id="cost-track-main" type="checkbox" ${trackDefault ? 'checked' : ''} />
                <div>
                  <div class="fw-700" style="font-size:13.5px;">Catat biaya non-sablon ke Mutasi Utama</div>
                  <div class="text-muted" style="font-size:12px;">Ongkir + Tetap + Lainnya akan dicatat sebagai pengeluaran di rekening di samping.</div>
                </div>
              </label>
              <div class="field">
                <label for="cost-account">Rekening Biaya Non-Sablon</label>
                <select id="cost-account" class="select">
                  ${accounts.map((a) => `<option value="${a.id}" ${Number(accDefault) === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
                </select>
              </div>
              <div class="field span-2">
                <label for="cost-notes">Catatan Biaya</label>
                <input id="cost-notes" class="input" value="${esc(c?.notes || '')}" placeholder="Keterangan tinta, film, packing, ekspedisi..." />
              </div>
            </div>

            <div class="summary-strip">
              <div class="summary-strip-item">
                <div class="label">Total Biaya Barang</div>
                <div class="val" id="cost-sum-goods">Rp 0</div>
              </div>
              <div class="summary-strip-item">
                <div class="label">Biaya Sablon</div>
                <div class="val" style="color:var(--sablon);" id="cost-sum-sablon">Rp 0</div>
              </div>
              <div class="summary-strip-item">
                <div class="label">Total Biaya</div>
                <div class="val" id="cost-sum-total">Rp 0</div>
              </div>
              <div class="summary-strip-item">
                <div class="label">Profit (Transaksi − Biaya)</div>
                <div class="val" id="cost-sum-profit">Rp 0</div>
              </div>
            </div>

            <div id="cost-minus-live-warning" class="callout callout-danger" hidden></div>

            <div style="display:flex; justify-content:flex-end; gap:10px;">
              <button class="btn btn-primary btn-lg" type="submit">${isEdit ? 'Pratinjau Dampak & Koreksi Biaya' : 'Simpan Biaya & Alokasikan 7 Pos Sisihan'}</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const form = panel.querySelector('#cost-form');
    const hppInputs = form.querySelectorAll('.cost-hpp-input');
    const sablonInp = form.querySelector('#cost-sablon');
    const shipInp = form.querySelector('#cost-shipping');
    const fixInp = form.querySelector('#cost-fixed');
    const othInp = form.querySelector('#cost-other');
    const minusWarn = form.querySelector('#cost-minus-live-warning');

    function recalcLive() {
      let goods = 0;
      hppInputs.forEach((inp) => {
        const qty = Number(inp.dataset.qty) || 0;
        const hpp = Math.max(0, parseIntInput(inp.value));
        const sub = qty * hpp;
        goods += sub;
        form.querySelector(`#cost-item-total-${inp.dataset.id}`).textContent = rp(sub);
      });
      const sab = Math.max(0, parseIntInput(sablonInp.value));
      const ship = Math.max(0, parseIntInput(shipInp.value));
      const fix = Math.max(0, parseIntInput(fixInp.value));
      const oth = Math.max(0, parseIntInput(othInp.value));
      const total = goods + sab + ship + fix + oth;
      const profit = tx.total_amount - total;

      form.querySelector('#cost-sum-goods').textContent = rp(goods);
      form.querySelector('#cost-sum-sablon').textContent = rp(sab);
      form.querySelector('#cost-sum-total').textContent = rp(total);
      const profEl = form.querySelector('#cost-sum-profit');
      profEl.textContent = rp(profit);
      profEl.className = `val ${profit < 0 ? 'text-danger' : 'text-success'}`;

      const oldSab = c ? Number(c.sablon_cost) : 0;
      const projSabBal = sablonBal.balance + (sab - oldSab);
      if (projSabBal < 0) {
        minusWarn.hidden = false;
        minusWarn.innerHTML = `<span><strong>PERINGATAN SALDO MINUS:</strong> Dengan Biaya Sablon ${rp(sab)}, saldo Mutasi Sablon diproyeksikan menjadi <strong>${rp(projSabBal)}</strong>.</span>`;
      } else {
        minusWarn.hidden = true;
      }
    }

    [...hppInputs, sablonInp, shipInp, fixInp, othInp].forEach((el) => el.addEventListener('input', recalcLive));
    recalcLive();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        items: [...hppInputs].map((inp) => ({
          id: Number(inp.dataset.id),
          hpp_unit: Math.max(0, parseIntInput(inp.value)),
        })),
        sablon_cost: Math.max(0, parseIntInput(sablonInp.value)),
        shipping_cost: Math.max(0, parseIntInput(shipInp.value)),
        fixed_cost: Math.max(0, parseIntInput(fixInp.value)),
        other_cost: Math.max(0, parseIntInput(othInp.value)),
        track_non_sablon_in_main: form.querySelector('#cost-track-main').checked,
        non_sablon_account_id: Number(form.querySelector('#cost-account').value) || null,
        notes: form.querySelector('#cost-notes').value.trim(),
      };

      try {
        if (!isEdit) {
          const res = await api.post(`/api/transactions/${tx.id}/costs`, payload);
          toast(
            res.warning_sablon_minus
              ? `Biaya disimpan! PERHATIAN: Saldo Mutasi Sablon minus (${rp(res.sablon_balance)})`
              : 'Biaya disimpan, Sablon masuk Mutasi Sablon & 7 Pos Sisihan teralokasi',
            res.warning_sablon_minus ? 'warning' : 'success',
            4500
          );
          await loadMeta();
          state.selectedTxId = tx.id;
          await renderCostsView(root, { state, loadMeta });
        } else {
          const prev = (await api.post(`/api/transactions/${tx.id}/costs/preview`, payload)).data;
          await openImpactConfirmModal({
            title: `Pratinjau Koreksi Biaya — ${tx.invoice_no}`,
            dangerWarning: prev.sablon_will_be_negative,
            rows: [
              { label: 'Total Biaya Barang', oldValue: rp(prev.old_goods_cost), newValue: rp(prev.new_goods_cost) },
              {
                label: 'Biaya Sablon',
                oldValue: rp(prev.old_sablon_cost),
                newValue: rp(prev.new_sablon_cost),
                highlight: prev.sablon_will_be_negative ? 'danger' : '',
              },
              {
                label: 'Saldo Mutasi Sablon',
                oldValue: rp(prev.current_sablon_balance),
                newValue: rp(prev.projected_sablon_balance),
                highlight: prev.sablon_will_be_negative ? 'danger' : 'success',
              },
              { label: 'Total Biaya', oldValue: rp(prev.old_total_cost), newValue: rp(prev.new_total_cost) },
              {
                label: 'Profit',
                oldValue: rp(prev.old_profit),
                newValue: rp(prev.new_profit),
                highlight: prev.new_profit < 0 ? 'danger' : 'success',
              },
              {
                label: 'Total Sisihan (7 Pos)',
                oldValue: rp(prev.sisihan_preview.old_total),
                newValue: rp(prev.sisihan_preview.new_total),
              },
              { label: 'Laba Bersih', oldValue: rp(prev.old_net_profit), newValue: rp(prev.new_net_profit) },
            ],
            mutasiEffects: prev.mutasi_effects || [],
            warnings: prev.warnings || [],
            confirmLabel: prev.sablon_will_be_negative ? 'Tetap Simpan (Saldo Minus)' : 'Simpan Koreksi & Catat Log',
            reasonPlaceholder: 'Contoh: Penyesuaian tarif sablon dari workshop setelah revisi jumlah warna',
            onConfirm: async (reason) => {
              const res = await api.post(`/api/transactions/${tx.id}/costs`, { ...payload, reason });
              toast(
                res.warning_sablon_minus
                  ? `Koreksi tersimpan! Peringatan: Saldo Mutasi Sablon minus (${rp(res.sablon_balance)})`
                  : 'Koreksi biaya disimpan sebagai baris penyesuaian & tercatat di Audit Log',
                res.warning_sablon_minus ? 'warning' : 'success',
                4500
              );
              await loadMeta();
              state.selectedTxId = tx.id;
              await renderCostsView(root, { state, loadMeta });
            },
          });
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  root.querySelectorAll('.cost-open-btn, .cost-select-row').forEach((el) => {
    el.addEventListener('click', (e) => {
      const id = Number(el.dataset.id);
      if (!id) return;
      e.stopPropagation();
      root.querySelectorAll('.cost-select-row').forEach((r) => {
        r.style.background = Number(r.dataset.id) === id ? 'var(--primary-soft)' : '';
      });
      root.querySelectorAll('.cost-open-btn').forEach((b) => {
        b.className = `btn ${Number(b.dataset.id) === id ? 'btn-primary' : 'btn-secondary'} btn-sm cost-open-btn`;
      });
      loadDetail(id);
    });
  });

  await loadDetail(selectedId);
}
