import { api } from '../api.js';
import {
  esc,
  rp,
  fmtDate,
  fmtDateTime,
  nowDateTimeInput,
  toIsoFromLocal,
  parseIntInput,
  payoutStatusBadge,
} from '../format.js';
import { openImpactConfirmModal, toast, renderEmptyState } from '../components.js';

export async function renderPayoutsView(root, { state, loadMeta }) {
  const [txListRes, accRes] = await Promise.all([api.get('/api/transactions'), api.get('/api/accounts')]);
  const txs = txListRes.data || [];
  const accounts = (accRes.data || []).filter((a) => a.is_active);

  if (txs.length === 0) {
    root.innerHTML = `<div class="card">${renderEmptyState('Belum ada transaksi', 'Buat transaksi terlebih dahulu sebelum mencatat payout vendor/produksi.')}</div>`;
    return;
  }

  let selectedId = state.selectedTxId && txs.some((t) => t.id === state.selectedTxId) ? state.selectedTxId : txs[0].id;
  state.selectedTxId = null;

  root.innerHTML = `
    <div class="section-stack">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Daftar Payout Vendor / Produksi</h2>
            <p class="card-subtitle">Acuan pelunasan adalah <strong>Total Biaya Barang (qty × HPP satuan)</strong></p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Tanggal</th>
                <th>Pemesan</th>
                <th class="num">Total Biaya Barang</th>
                <th class="num">Total Payout</th>
                <th class="num">Selisih</th>
                <th>Status</th>
                <th style="text-align:right;">Pilih</th>
              </tr>
            </thead>
            <tbody>
              ${txs
                .map(
                  (t) => `
                <tr class="po-select-row" data-id="${t.id}" style="cursor:pointer; ${t.id === selectedId ? 'background:var(--primary-soft);' : ''}">
                  <td class="mono fw-700">${esc(t.invoice_no)}</td>
                  <td class="nowrap">${fmtDate(t.transaction_date)}</td>
                  <td>${esc(t.customer_name)}</td>
                  <td class="num mono">${rp(t.total_goods_cost)}</td>
                  <td class="num mono fw-600">${rp(t.total_payout)}</td>
                  <td class="num mono ${t.payout_diff < 0 ? 'text-warning' : t.payout_diff > 0 ? 'text-info' : 'text-success'}">${t.payout_diff === 0 ? 'Rp 0' : (t.payout_diff > 0 ? '+' : '') + rp(t.payout_diff)}</td>
                  <td>${payoutStatusBadge(t.payout_status)}</td>
                  <td style="text-align:right;">
                    <button class="btn ${t.id === selectedId ? 'btn-primary' : 'btn-secondary'} btn-sm po-open-btn" data-id="${t.id}" type="button">Kelola</button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div id="po-detail-panel"></div>
    </div>
  `;

  const panel = root.querySelector('#po-detail-panel');

  async function loadDetail(txId) {
    selectedId = txId;
    panel.innerHTML = `<div class="card"><div class="card-body"><div class="loading-state" style="padding:20px;"><div class="spinner"></div></div></div></div>`;

    const { data: tx } = await api.get(`/api/transactions/${txId}`);
    const p1 = tx.payouts.find((p) => p.slot === 1) || null;
    const p2 = tx.payouts.find((p) => p.slot === 2) || null;

    function renderSlot(slot, existing) {
      const defaultAmt = existing
        ? existing.amount
        : slot === 2
          ? Math.max(0, tx.total_goods_cost - tx.total_payout)
          : 0;
      const dtVal = existing?.paid_at ? existing.paid_at.slice(0, 16) : nowDateTimeInput();

      return `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Payout ${slot}</h3>
              <p class="card-subtitle">${existing ? `${esc(existing.vendor_name || 'Vendor')} · ${rp(existing.amount)} via ${esc(existing.account_name)} (${fmtDateTime(existing.paid_at)})` : 'Belum dibayarkan'}</p>
            </div>
            ${existing ? `<span class="badge badge-info">Sudah Tercatat</span>` : `<span class="badge badge-neutral">Kosong</span>`}
          </div>
          <div class="card-body">
            <form class="po-slot-form section-stack" style="gap:12px;" data-slot="${slot}">
              <div class="field">
                <label for="po-vendor-${slot}">Nama Vendor / Produksi</label>
                <input id="po-vendor-${slot}" class="input" value="${esc(existing?.vendor_name || p1?.vendor_name || '')}" placeholder="Contoh: Konveksi Maju Jaya" />
              </div>
              <div class="field">
                <label for="po-amt-${slot}">Nominal Payout</label>
                <div class="input-prefix-wrap">
                  <span class="input-prefix">Rp</span>
                  <input id="po-amt-${slot}" class="input input-mono" type="number" min="0" step="1000" value="${defaultAmt}" required />
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="po-acc-${slot}">Sumber Rekening</label>
                  <select id="po-acc-${slot}" class="select" required>
                    ${accounts
                      .map(
                        (a) => `<option value="${a.id}" ${existing && existing.account_id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="po-at-${slot}">Tanggal / Waktu</label>
                  <input id="po-at-${slot}" class="input" type="datetime-local" value="${esc(dtVal)}" required />
                </div>
              </div>
              <div class="field">
                <label for="po-notes-${slot}">Catatan</label>
                <input id="po-notes-${slot}" class="input" value="${esc(existing?.notes || '')}" placeholder="DP jahit, pelunasan produksi, dll." />
              </div>
              <div style="display:flex; justify-content:flex-end; gap:8px;">
                ${!existing && slot === 2 && tx.total_goods_cost > tx.total_payout ? `<button class="btn btn-secondary btn-sm po-fill-sisa" data-slot="${slot}" data-sisa="${tx.total_goods_cost - tx.total_payout}" type="button">Isi Sisa (${rp(tx.total_goods_cost - tx.total_payout)})</button>` : ''}
                <button class="btn btn-primary" type="submit">${existing ? 'Pratinjau & Koreksi' : `Simpan Payout ${slot}`}</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    panel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Detail Payout — <span class="mono">${esc(tx.invoice_no)}</span></h2>
            <p class="card-subtitle">${tx.items.map((i) => `${i.qty}× ${esc(i.item_name)}`).join(' · ')}</p>
          </div>
          ${payoutStatusBadge(tx.payout_status)}
        </div>
        <div class="card-body section-stack">
          <div class="summary-strip">
            <div class="summary-strip-item">
              <div class="label">Acuan Total Biaya Barang</div>
              <div class="val">${rp(tx.total_goods_cost)}</div>
            </div>
            <div class="summary-strip-item">
              <div class="label">Total Payout Dibayar</div>
              <div class="val">${rp(tx.total_payout)}</div>
            </div>
            <div class="summary-strip-item">
              <div class="label">Sisa Kewajiban Vendor</div>
              <div class="val ${tx.payout_diff < 0 ? 'text-warning' : tx.payout_diff > 0 ? 'text-info' : 'text-success'}">${tx.payout_diff === 0 ? 'Lunas (Rp 0)' : (tx.payout_diff > 0 ? 'Lebih +' : 'Kurang ') + rp(Math.abs(tx.payout_diff))}</div>
            </div>
          </div>
          <div class="grid-2">
            ${renderSlot(1, p1)}
            ${renderSlot(2, p2)}
          </div>
        </div>
      </div>
    `;

    panel.querySelectorAll('.po-fill-sisa').forEach((btn) => {
      btn.addEventListener('click', () => {
        panel.querySelector(`#po-amt-${btn.dataset.slot}`).value = btn.dataset.sisa;
      });
    });

    panel.querySelectorAll('.po-slot-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slot = Number(form.dataset.slot);
        const existing = slot === 1 ? p1 : p2;
        const payload = {
          slot,
          vendor_name: form.querySelector(`#po-vendor-${slot}`).value.trim(),
          amount: Math.max(0, parseIntInput(form.querySelector(`#po-amt-${slot}`).value)),
          account_id: Number(form.querySelector(`#po-acc-${slot}`).value),
          paid_at: toIsoFromLocal(form.querySelector(`#po-at-${slot}`).value),
          notes: form.querySelector(`#po-notes-${slot}`).value.trim(),
        };

        try {
          if (!existing) {
            await api.post(`/api/transactions/${tx.id}/payouts`, payload);
            toast(`Payout ${slot} disimpan & tercatat keluar di Mutasi Utama`, 'success');
            await loadMeta();
            state.selectedTxId = tx.id;
            await renderPayoutsView(root, { state, loadMeta });
          } else {
            const prev = (await api.post(`/api/transactions/${tx.id}/payouts/preview`, payload)).data;
            await openImpactConfirmModal({
              title: `Koreksi Payout ${slot} — ${tx.invoice_no}`,
              rows: [
                { label: 'Nominal Payout', oldValue: rp(prev.old_amount), newValue: rp(prev.new_amount) },
                { label: 'Sumber Rekening', oldValue: prev.old_account_name, newValue: prev.new_account_name },
                { label: 'Total Payout', oldValue: rp(prev.old_total_payout), newValue: rp(prev.new_total_payout) },
                { label: 'Status Payout', oldValue: prev.old_status, newValue: prev.new_status },
              ],
              mutasiEffects: prev.mutasi_effects || [],
              warnings: prev.warnings || [],
              reasonPlaceholder: 'Contoh: Potongan keterlambatan vendor atau koreksi nominal transfer',
              onConfirm: async (reason) => {
                await api.post(`/api/transactions/${tx.id}/payouts`, { ...payload, reason });
                toast('Koreksi payout disimpan sebagai baris penyesuaian', 'success');
                await loadMeta();
                state.selectedTxId = tx.id;
                await renderPayoutsView(root, { state, loadMeta });
              },
            });
          }
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  root.querySelectorAll('.po-open-btn, .po-select-row').forEach((el) => {
    el.addEventListener('click', (e) => {
      const id = Number(el.dataset.id);
      if (!id) return;
      e.stopPropagation();
      root.querySelectorAll('.po-select-row').forEach((r) => {
        r.style.background = Number(r.dataset.id) === id ? 'var(--primary-soft)' : '';
      });
      root.querySelectorAll('.po-open-btn').forEach((b) => {
        b.className = `btn ${Number(b.dataset.id) === id ? 'btn-primary' : 'btn-secondary'} btn-sm po-open-btn`;
      });
      loadDetail(id);
    });
  });

  await loadDetail(selectedId);
}
