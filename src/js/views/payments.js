import { api } from '../api.js';
import {
  esc,
  rp,
  fmtDate,
  fmtDateTime,
  nowDateTimeInput,
  toIsoFromLocal,
  parseIntInput,
  paymentStatusBadge,
} from '../format.js';
import { openImpactConfirmModal, toast, renderEmptyState } from '../components.js';

export async function renderPaymentsView(root, { state, loadMeta }) {
  const [txListRes, accRes] = await Promise.all([api.get('/api/transactions'), api.get('/api/accounts')]);
  const txs = txListRes.data || [];
  const accounts = (accRes.data || []).filter((a) => a.is_active);
  state.accounts = accRes.data || [];

  if (txs.length === 0) {
    root.innerHTML = `<div class="card">${renderEmptyState('Belum ada transaksi', 'Buat transaksi terlebih dahulu sebelum mencatat pembayaran DP atau pelunasan.')}</div>`;
    return;
  }

  let selectedId = state.selectedTxId && txs.some((t) => t.id === state.selectedTxId) ? state.selectedTxId : txs[0].id;
  state.selectedTxId = null;

  root.innerHTML = `
    <div class="section-stack">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Daftar Pembayaran Invoice</h2>
            <p class="card-subtitle">Pilih invoice untuk mencatat atau mengoreksi DP (1) &amp; Pelunasan (2)</p>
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
                <th class="num">Total Dibayar</th>
                <th class="num">Selisih</th>
                <th>Status</th>
                <th style="text-align:right;">Pilih</th>
              </tr>
            </thead>
            <tbody>
              ${txs
                .map(
                  (t) => `
                <tr class="pay-select-row" data-id="${t.id}" style="cursor:pointer; ${t.id === selectedId ? 'background:var(--primary-soft);' : ''}">
                  <td class="mono fw-700">${esc(t.invoice_no)}</td>
                  <td class="nowrap">${fmtDate(t.transaction_date)}</td>
                  <td>
                    <div class="fw-600">${esc(t.customer_name)}</div>
                    <div class="text-muted" style="font-size:12px;">${esc(t.company_name || '-')}</div>
                  </td>
                  <td class="num mono">${rp(t.total_amount)}</td>
                  <td class="num mono fw-600">${rp(t.total_paid)}</td>
                  <td class="num mono ${t.payment_diff < 0 ? 'text-warning' : t.payment_diff > 0 ? 'text-info' : 'text-success'}">${t.payment_diff === 0 ? 'Rp 0' : (t.payment_diff > 0 ? '+' : '') + rp(t.payment_diff)}</td>
                  <td>${paymentStatusBadge(t.payment_status, t.total_paid)}</td>
                  <td style="text-align:right;">
                    <button class="btn ${t.id === selectedId ? 'btn-primary' : 'btn-secondary'} btn-sm pay-open-btn" data-id="${t.id}" type="button">Kelola</button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div id="pay-detail-panel"></div>
    </div>
  `;

  const panel = root.querySelector('#pay-detail-panel');

  async function loadDetail(txId) {
    selectedId = txId;
    panel.innerHTML = `<div class="card"><div class="card-body"><div class="loading-state" style="padding:20px;"><div class="spinner"></div></div></div></div>`;

    const { data: tx } = await api.get(`/api/transactions/${txId}`);
    const p1 = tx.payments.find((p) => p.slot === 1) || null;
    const p2 = tx.payments.find((p) => p.slot === 2) || null;

    function renderSlotCard(slot, existing) {
      const title = slot === 1 ? 'Pembayaran 1 (DP)' : 'Pembayaran 2 (Pelunasan / Lanjutan)';
      const defaultAmt = existing
        ? existing.amount
        : slot === 2
          ? Math.max(0, tx.total_amount - tx.total_paid)
          : 0;
      const dtVal = existing?.paid_at ? existing.paid_at.slice(0, 16) : nowDateTimeInput();

      return `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${title}</h3>
              <p class="card-subtitle">${existing ? `Tersimpan: ${rp(existing.amount)} via ${esc(existing.account_name)} (${fmtDateTime(existing.paid_at)})` : 'Belum tercatat'}</p>
            </div>
            ${existing ? `<span class="badge badge-info">Sudah Tercatat</span>` : `<span class="badge badge-neutral">Kosong</span>`}
          </div>
          <div class="card-body">
            <form class="pay-slot-form section-stack" style="gap:12px;" data-slot="${slot}">
              <div class="field">
                <label for="pay-amt-${slot}">Nominal</label>
                <div class="input-prefix-wrap">
                  <span class="input-prefix">Rp</span>
                  <input id="pay-amt-${slot}" class="input input-mono" type="number" min="0" step="1000" value="${defaultAmt}" required />
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="pay-acc-${slot}">Cara Bayar / Rekening</label>
                  <select id="pay-acc-${slot}" class="select" required>
                    ${accounts
                      .map(
                        (a) =>
                          `<option value="${a.id}" ${existing && existing.account_id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="pay-at-${slot}">Waktu Bayar</label>
                  <input id="pay-at-${slot}" class="input" type="datetime-local" value="${esc(dtVal)}" required />
                </div>
              </div>
              <div class="field">
                <label for="pay-notes-${slot}">Catatan</label>
                <input id="pay-notes-${slot}" class="input" value="${esc(existing?.notes || '')}" placeholder="No. referensi transfer, pengirim, dll." />
              </div>
              <div style="display:flex; justify-content:flex-end; gap:8px;">
                ${!existing && slot === 2 && tx.total_amount > tx.total_paid ? `<button class="btn btn-secondary btn-sm pay-fill-sisa" data-slot="${slot}" data-sisa="${tx.total_amount - tx.total_paid}" type="button">Isi Sisa (${rp(tx.total_amount - tx.total_paid)})</button>` : ''}
                <button class="btn btn-primary" type="submit">${existing ? 'Pratinjau & Koreksi' : `Simpan ${slot === 1 ? 'DP' : 'Pelunasan'}`}</button>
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
            <h2 class="card-title">Detail Pembayaran — <span class="mono">${esc(tx.invoice_no)}</span></h2>
            <p class="card-subtitle">${esc(tx.customer_name)} ${tx.company_name ? '· ' + esc(tx.company_name) : ''}</p>
          </div>
          ${paymentStatusBadge(tx.payment_status, tx.total_paid)}
        </div>
        <div class="card-body section-stack">
          <div class="summary-strip">
            <div class="summary-strip-item">
              <div class="label">Jumlah Transaksi</div>
              <div class="val">${rp(tx.total_amount)}</div>
            </div>
            <div class="summary-strip-item">
              <div class="label">Total Sudah Dibayar</div>
              <div class="val text-success">${rp(tx.total_paid)}</div>
            </div>
            <div class="summary-strip-item">
              <div class="label">Sisa / Selisih</div>
              <div class="val ${tx.payment_diff < 0 ? 'text-warning' : tx.payment_diff > 0 ? 'text-info' : 'text-success'}">${tx.payment_diff === 0 ? 'Lunas (Rp 0)' : (tx.payment_diff > 0 ? '+' : '') + rp(tx.payment_diff)}</div>
            </div>
          </div>

          <div class="grid-2">
            ${renderSlotCard(1, p1)}
            ${renderSlotCard(2, p2)}
          </div>
        </div>
      </div>
    `;

    panel.querySelectorAll('.pay-fill-sisa').forEach((btn) => {
      btn.addEventListener('click', () => {
        panel.querySelector(`#pay-amt-${btn.dataset.slot}`).value = btn.dataset.sisa;
      });
    });

    panel.querySelectorAll('.pay-slot-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slot = Number(form.dataset.slot);
        const existing = slot === 1 ? p1 : p2;
        const payload = {
          slot,
          amount: Math.max(0, parseIntInput(form.querySelector(`#pay-amt-${slot}`).value)),
          account_id: Number(form.querySelector(`#pay-acc-${slot}`).value),
          paid_at: toIsoFromLocal(form.querySelector(`#pay-at-${slot}`).value),
          notes: form.querySelector(`#pay-notes-${slot}`).value.trim(),
        };

        try {
          if (!existing) {
            await api.post(`/api/transactions/${tx.id}/payments`, payload);
            toast(`Pembayaran ${slot === 1 ? 'DP' : 'Pelunasan'} disimpan & masuk ke Mutasi Utama`, 'success');
            await loadMeta();
            state.selectedTxId = tx.id;
            await renderPaymentsView(root, { state, loadMeta });
          } else {
            const prev = (await api.post(`/api/transactions/${tx.id}/payments/preview`, payload)).data;
            await openImpactConfirmModal({
              title: `Koreksi Pembayaran ${slot === 1 ? 'DP' : 'Pelunasan'} — ${tx.invoice_no}`,
              rows: [
                { label: 'Nominal', oldValue: rp(prev.old_amount), newValue: rp(prev.new_amount) },
                { label: 'Rekening', oldValue: prev.old_account_name, newValue: prev.new_account_name },
                { label: 'Total Dibayar', oldValue: rp(prev.old_total_paid), newValue: rp(prev.new_total_paid) },
                { label: 'Status Pembayaran', oldValue: prev.old_status, newValue: prev.new_status },
              ],
              mutasiEffects: prev.mutasi_effects || [],
              warnings: prev.warnings || [],
              reasonPlaceholder: 'Contoh: Salah input metode bayar dari BCA seharusnya BPD Bali',
              onConfirm: async (reason) => {
                await api.post(`/api/transactions/${tx.id}/payments`, { ...payload, reason });
                toast('Koreksi pembayaran disimpan sebagai baris penyesuaian', 'success');
                await loadMeta();
                state.selectedTxId = tx.id;
                await renderPaymentsView(root, { state, loadMeta });
              },
            });
          }
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  root.querySelectorAll('.pay-open-btn, .pay-select-row').forEach((el) => {
    el.addEventListener('click', (e) => {
      const id = Number(el.dataset.id);
      if (!id) return;
      e.stopPropagation();
      root.querySelectorAll('.pay-select-row').forEach((r) => {
        r.style.background = Number(r.dataset.id) === id ? 'var(--primary-soft)' : '';
      });
      root.querySelectorAll('.pay-open-btn').forEach((b) => {
        b.className = `btn ${Number(b.dataset.id) === id ? 'btn-primary' : 'btn-secondary'} btn-sm pay-open-btn`;
      });
      loadDetail(id);
    });
  });

  await loadDetail(selectedId);
}
