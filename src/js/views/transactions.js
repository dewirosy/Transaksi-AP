import { api } from '../api.js';
import {
  esc,
  rp,
  num,
  fmtDate,
  todayInput,
  parseIntInput,
  orderStatusBadge,
  paymentStatusBadge,
  payoutStatusBadge,
} from '../format.js';
import { openModal, openImpactConfirmModal, toast, renderEmptyState } from '../components.js';

export async function renderTransactionsView(root, { state, navigate, loadMeta }) {
  const res = await api.get('/api/transactions');
  const txs = res.data || [];

  root.innerHTML = `
    <div class="section-stack">
      <div class="toolbar">
        <div class="toolbar-group" style="flex:1; min-width:240px;">
          <input id="tx-search" class="input" style="max-width:340px;" type="search" placeholder="Cari invoice, pemesan, perusahaan..." />
          <select id="tx-filter-order" class="select" style="max-width:190px;">
            <option value="">Semua Status Pesanan</option>
            <option value="belum transaksi">Belum Transaksi</option>
            <option value="produksi">Produksi</option>
            <option value="ready">Ready</option>
            <option value="selesai">Selesai</option>
          </select>
          <select id="tx-filter-pay" class="select" style="max-width:170px;">
            <option value="">Semua Status Bayar</option>
            <option value="lunas">Lunas</option>
            <option value="kurang">Kurang</option>
            <option value="lebih">Lebih</option>
          </select>
        </div>
        <button class="btn btn-primary" id="btn-new-tx" type="button">+ Transaksi Baru</button>
      </div>

      <div class="card">
        <div class="table-wrap" id="tx-table-wrap"></div>
      </div>
    </div>
  `;

  const wrap = root.querySelector('#tx-table-wrap');
  const searchEl = root.querySelector('#tx-search');
  const orderEl = root.querySelector('#tx-filter-order');
  const payEl = root.querySelector('#tx-filter-pay');

  function renderTable() {
    const q = searchEl.value.trim().toLowerCase();
    const os = orderEl.value;
    const ps = payEl.value;

    const filtered = txs.filter((t) => {
      if (os && t.order_status !== os) return false;
      if (ps && t.payment_status !== ps) return false;
      if (q) {
        const hay = `${t.invoice_no} ${t.customer_name} ${t.company_name} ${t.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      wrap.innerHTML = renderEmptyState(
        'Belum ada transaksi yang cocok',
        'Buat transaksi multi-item baru untuk otomatis muncul di Pembayaran, Biaya, Payout, dan Sisihan.',
        `<button class="btn btn-primary btn-sm" id="tx-empty-add" type="button">+ Transaksi Baru</button>`
      );
      wrap.querySelector('#tx-empty-add')?.addEventListener('click', () => {
        openTransactionFormModal({
          state,
          onSaved: async () => {
            await loadMeta();
            await renderTransactionsView(root, { state, navigate, loadMeta });
          },
        });
      });
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>No. Invoice</th>
            <th>Tanggal</th>
            <th>Pemesan</th>
            <th class="num">Qty (Item)</th>
            <th class="num">Total Transaksi</th>
            <th class="num">Profit</th>
            <th>Pesanan</th>
            <th>Pembayaran</th>
            <th>Payout</th>
            <th style="text-align:right;">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map(
              (t) => `
            <tr>
              <td class="mono fw-700">${esc(t.invoice_no)}</td>
              <td class="nowrap">${fmtDate(t.transaction_date)}</td>
              <td>
                <div class="fw-600">${esc(t.customer_name)}</div>
                <div class="text-muted" style="font-size:12px;">${esc(t.company_name || '-')}</div>
              </td>
              <td class="num mono">${num(t.total_qty)} <span class="text-muted" style="font-size:12px;">(${t.item_count})</span></td>
              <td class="num mono fw-700">${rp(t.total_amount)}</td>
              <td class="num mono ${t.profit < 0 ? 'text-danger' : 'text-success'}">${t.has_saved_cost ? rp(t.profit) : '<span class="text-muted">Belum hitung</span>'}</td>
              <td>${orderStatusBadge(t.order_status)}</td>
              <td>${paymentStatusBadge(t.payment_status, t.total_paid)}</td>
              <td>${payoutStatusBadge(t.payout_status)}</td>
              <td>
                <div class="row-actions">
                  <button class="btn btn-secondary btn-sm tx-btn-detail" data-id="${t.id}" type="button">Detail</button>
                  <button class="btn btn-ghost btn-sm tx-btn-edit" data-id="${t.id}" type="button">Edit</button>
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.tx-btn-detail').forEach((btn) => {
      btn.addEventListener('click', () => openTransactionDetailModal(Number(btn.dataset.id), { state, navigate, loadMeta, onChanged: () => renderTransactionsView(root, { state, navigate, loadMeta }) }));
    });
    wrap.querySelectorAll('.tx-btn-edit').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const det = await api.get(`/api/transactions/${btn.dataset.id}`);
        openTransactionFormModal({
          state,
          existing: det.data,
          onSaved: async () => {
            await loadMeta();
            await renderTransactionsView(root, { state, navigate, loadMeta });
          },
        });
      });
    });
  }

  searchEl.addEventListener('input', renderTable);
  orderEl.addEventListener('change', renderTable);
  payEl.addEventListener('change', renderTable);
  root.querySelector('#btn-new-tx').addEventListener('click', () => {
    openTransactionFormModal({
      state,
      onSaved: async () => {
        await loadMeta();
        await renderTransactionsView(root, { state, navigate, loadMeta });
      },
    });
  });

  renderTable();

  if (state.selectedTxId) {
    const id = state.selectedTxId;
    state.selectedTxId = null;
    if (txs.some((t) => t.id === id)) {
      openTransactionDetailModal(id, { state, navigate, loadMeta, onChanged: () => renderTransactionsView(root, { state, navigate, loadMeta }) });
    }
  }
}

export async function openTransactionDetailModal(txId, { state, navigate, loadMeta, onChanged }) {
  const { data: tx } = await api.get(`/api/transactions/${txId}`);

  const { dialog, close } = openModal({
    title: `Invoice ${tx.invoice_no}`,
    size: 'lg',
    bodyHtml: `
      <div class="summary-strip">
        <div class="summary-strip-item">
          <div class="label">Pemesan</div>
          <div style="font-weight:700; margin-top:2px;">${esc(tx.customer_name)}</div>
          <div class="text-muted" style="font-size:12px;">${esc(tx.company_name || '-')}</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Tanggal</div>
          <div class="fw-700" style="margin-top:2px;">${fmtDate(tx.transaction_date)}</div>
          <div style="margin-top:4px;">${orderStatusBadge(tx.order_status)}</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Total Transaksi</div>
          <div class="val">${rp(tx.total_amount)}</div>
          <div class="text-muted" style="font-size:12px;">${num(tx.total_qty)} pcs · ${tx.items.length} item</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Status Bayar</div>
          <div style="margin-top:4px;">${paymentStatusBadge(tx.payment_status, tx.total_paid)}</div>
          <div class="mono text-secondary" style="font-size:12px; margin-top:2px;">Dibayar ${rp(tx.total_paid)}</div>
        </div>
      </div>

      ${tx.notes ? `<div class="callout callout-info"><span><strong>Keterangan:</strong> ${esc(tx.notes)}</span></div>` : ''}

      <div>
        <h3 class="card-title" style="margin-bottom:8px;">Daftar Item Pesanan</h3>
        <div class="table-wrap" style="border:1px solid var(--border); border-radius:var(--radius-sm);">
          <table class="data-table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama Produk</th>
                <th>Kategori</th>
                <th class="num">Qty</th>
                <th class="num">Harga Satuan</th>
                <th class="num">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${tx.items
                .map(
                  (it) => `
                <tr>
                  <td class="mono">${esc(it.item_code || '-')}</td>
                  <td>
                    <div class="fw-600">${esc(it.item_name)}</div>
                    ${it.notes ? `<div class="text-muted" style="font-size:12px;">${esc(it.notes)}</div>` : ''}
                  </td>
                  <td>${esc(it.category || '-')}</td>
                  <td class="num mono">${num(it.qty)}</td>
                  <td class="num mono">${rp(it.unit_price)}</td>
                  <td class="num mono fw-700">${rp(it.subtotal)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="summary-strip">
        <div class="summary-strip-item">
          <div class="label">Biaya Barang (HPP)</div>
          <div class="val">${rp(tx.total_goods_cost)}</div>
          <div style="margin-top:4px;">${payoutStatusBadge(tx.payout_status)}</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Biaya Sablon (Terpisah)</div>
          <div class="val" style="color:var(--sablon);">${rp(tx.sablon_cost)}</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Total Biaya</div>
          <div class="val">${rp(tx.total_cost)}</div>
        </div>
        <div class="summary-strip-item">
          <div class="label">Profit / Laba Bersih</div>
          <div class="val ${tx.profit < 0 ? 'text-danger' : 'text-success'}">${rp(tx.profit)}</div>
          <div class="text-muted" style="font-size:12px;">Bersih: ${rp(tx.net_profit)}</div>
        </div>
      </div>

      <div class="toolbar-group no-print">
        <button class="btn btn-secondary btn-sm" id="det-go-pay" type="button">Input Pembayaran</button>
        <button class="btn btn-secondary btn-sm" id="det-go-cost" type="button">Biaya &amp; Sablon</button>
        <button class="btn btn-secondary btn-sm" id="det-go-payout" type="button">Payout Vendor</button>
        <button class="btn btn-secondary btn-sm" id="det-go-sisihan" type="button">Lihat Sisihan</button>
        <button class="btn btn-ghost btn-sm" id="det-print" type="button">Cetak</button>
      </div>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="det-edit" type="button">Edit Transaksi</button>
      <button class="btn btn-primary" id="det-close" type="button">Tutup</button>
    `,
  });

  dialog.querySelector('#det-close')?.addEventListener('click', close);
  dialog.querySelector('#det-print')?.addEventListener('click', () => window.print());
  dialog.querySelector('#det-go-pay')?.addEventListener('click', () => { close(); navigate('pembayaran', { txId: tx.id }); });
  dialog.querySelector('#det-go-cost')?.addEventListener('click', () => { close(); navigate('biaya', { txId: tx.id }); });
  dialog.querySelector('#det-go-payout')?.addEventListener('click', () => { close(); navigate('payout', { txId: tx.id }); });
  dialog.querySelector('#det-go-sisihan')?.addEventListener('click', () => { close(); navigate('sisihan', { txId: tx.id }); });
  dialog.querySelector('#det-edit')?.addEventListener('click', () => {
    close();
    openTransactionFormModal({
      state,
      existing: tx,
      onSaved: async () => {
        await loadMeta();
        if (onChanged) await onChanged();
      },
    });
  });
}

export async function openTransactionFormModal({ state, existing = null, onSaved }) {
  const isEdit = Boolean(existing);
  const customers = state.customers || [];
  const products = (state.products || []).filter((p) => p.is_active || isEdit);

  let defaultInvoice = existing?.invoice_no || '';
  if (!isEdit) {
    try {
      const next = await api.get(`/api/transactions/next-invoice?date=${todayInput()}`);
      defaultInvoice = next.invoice_no;
    } catch {
      defaultInvoice = `INV-${todayInput().slice(0, 7).replace('-', '')}-001`;
    }
  }

  let items = isEdit
    ? existing.items.map((it) => ({
        product_id: it.product_id || '',
        item_code: it.item_code || '',
        item_name: it.item_name || '',
        category: it.category || '',
        notes: it.notes || '',
        qty: Number(it.qty) || 1,
        unit_price: Number(it.unit_price) || 0,
        hpp_unit: Number(it.hpp_unit) || 0,
      }))
    : [
        {
          product_id: products[0]?.id || '',
          item_code: products[0]?.code || '',
          item_name: products[0]?.name || '',
          category: products[0]?.category || '',
          notes: '',
          qty: 1,
          unit_price: Number(products[0]?.default_price) || 0,
          hpp_unit: Number(products[0]?.default_hpp) || 0,
        },
      ];

  const { dialog, close } = openModal({
    title: isEdit ? `Edit Transaksi ${existing.invoice_no}` : 'Transaksi Baru (Multi-Item)',
    size: 'lg',
    bodyHtml: `
      <form id="tx-form" class="section-stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="tx-invoice">No. Invoice <span class="text-danger">*</span></label>
            <input id="tx-invoice" class="input input-mono" value="${esc(defaultInvoice)}" required />
          </div>
          <div class="field">
            <label for="tx-date">Tanggal Transaksi <span class="text-danger">*</span></label>
            <input id="tx-date" class="input" type="date" value="${esc(existing?.transaction_date || todayInput())}" required />
          </div>
          <div class="field">
            <label for="tx-customer">Nama Pemesan <span class="text-danger">*</span></label>
            <select id="tx-customer" class="select">
              <option value="">-- Pilih dari Master Pelanggan --</option>
              ${customers
                .map(
                  (c) =>
                    `<option value="${c.id}" data-name="${esc(c.name)}" data-company="${esc(c.company_name || '')}" ${Number(existing?.customer_id) === c.id ? 'selected' : ''}>${esc(c.name)}${c.company_name ? ' — ' + esc(c.company_name) : ''}</option>`
                )
                .join('')}
            </select>
            <input id="tx-customer-name" class="input" style="margin-top:6px;" placeholder="Atau ketik nama pemesan" value="${esc(existing?.customer_name || '')}" required />
          </div>
          <div class="field">
            <label for="tx-company">Nama Perusahaan</label>
            <input id="tx-company" class="input" placeholder="Opsional" value="${esc(existing?.company_name || '')}" />
            <label for="tx-status" style="margin-top:6px;">Status Pesanan</label>
            <select id="tx-status" class="select">
              ${['belum transaksi', 'produksi', 'ready', 'selesai']
                .map(
                  (st) =>
                    `<option value="${st}" ${(existing?.order_status || 'belum transaksi') === st ? 'selected' : ''}>${st[0].toUpperCase() + st.slice(1)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field span-2">
            <label for="tx-notes">Keterangan</label>
            <input id="tx-notes" class="input" placeholder="Detail ukuran, deadline, catatan sablon..." value="${esc(existing?.notes || '')}" />
          </div>
        </div>

        <div>
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
            <label style="font-size:13px; font-weight:700;">Item Pesanan (1 Invoice = N Produk)</label>
            <button class="btn btn-secondary btn-sm" type="button" id="tx-add-item">+ Tambah Item</button>
          </div>
          <div class="item-editor-list" id="tx-items-container"></div>
        </div>

        <div class="summary-strip">
          <div class="summary-strip-item">
            <div class="label">Jumlah Item</div>
            <div class="val" id="tx-sum-count">0 baris</div>
          </div>
          <div class="summary-strip-item">
            <div class="label">Total Qty</div>
            <div class="val" id="tx-sum-qty">0 pcs</div>
          </div>
          <div class="summary-strip-item">
            <div class="label">Total Transaksi</div>
            <div class="val text-success" id="tx-sum-amount">Rp 0</div>
          </div>
        </div>
        ${isEdit ? `<div class="callout callout-warning"><span>Edit transaksi tersimpan wajib menampilkan <strong>pratinjau dampak</strong> dan mengisi <strong>alasan perubahan</strong> sebelum disimpan.</span></div>` : ''}
      </form>
    `,
    footerHtml: `
      <button class="btn btn-secondary" type="button" id="tx-cancel">Batal</button>
      <button class="btn btn-primary" type="button" id="tx-save">${isEdit ? 'Pratinjau & Simpan Perubahan' : 'Simpan Transaksi'}</button>
    `,
  });

  const custSelect = dialog.querySelector('#tx-customer');
  const custNameInput = dialog.querySelector('#tx-customer-name');
  const companyInput = dialog.querySelector('#tx-company');
  const container = dialog.querySelector('#tx-items-container');

  custSelect.addEventListener('change', () => {
    const opt = custSelect.selectedOptions[0];
    if (opt && opt.value) {
      custNameInput.value = opt.dataset.name || '';
      companyInput.value = opt.dataset.company || '';
    }
  });

  function updateSummary() {
    let totalQty = 0;
    let totalAmount = 0;
    items.forEach((it) => {
      totalQty += Math.max(0, Number(it.qty) || 0);
      totalAmount += (Math.max(0, Number(it.qty) || 0)) * (Math.max(0, Number(it.unit_price) || 0));
    });
    dialog.querySelector('#tx-sum-count').textContent = `${items.length} baris`;
    dialog.querySelector('#tx-sum-qty').textContent = `${num(totalQty)} pcs`;
    dialog.querySelector('#tx-sum-amount').textContent = rp(totalAmount);
  }

  function renderItems() {
    container.innerHTML = items
      .map(
        (it, idx) => `
      <div class="item-editor-row" data-idx="${idx}">
        <div class="item-editor-grid">
          <div class="field">
            <label>Produk #${idx + 1}</label>
            <select class="select it-product" data-idx="${idx}">
              <option value="">-- Pilih / ketik manual --</option>
              ${products
                .map(
                  (p) =>
                    `<option value="${p.id}" data-code="${esc(p.code)}" data-name="${esc(p.name)}" data-cat="${esc(p.category)}" data-price="${p.default_price}" data-hpp="${p.default_hpp}" ${Number(it.product_id) === p.id ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>Qty</label>
            <input class="input input-mono it-qty" type="number" min="1" step="1" data-idx="${idx}" value="${esc(it.qty)}" />
          </div>
          <div class="field">
            <label>Harga Satuan</label>
            <div class="input-prefix-wrap">
              <span class="input-prefix">Rp</span>
              <input class="input input-mono it-price" type="number" min="0" step="500" data-idx="${idx}" value="${esc(it.unit_price)}" />
            </div>
          </div>
          <div class="field">
            <label>Subtotal</label>
            <div class="item-subtotal-box" id="it-sub-${idx}">${rp((Number(it.qty) || 0) * (Number(it.unit_price) || 0))}</div>
          </div>
          <button class="icon-btn it-remove" type="button" data-idx="${idx}" title="Hapus baris" ${items.length === 1 ? 'disabled style="opacity:0.3;"' : ''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
          </button>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label style="font-size:11.5px;">Nama Pesanan</label>
            <input class="input it-name" style="min-height:38px; font-size:13.5px;" data-idx="${idx}" value="${esc(it.item_name)}" placeholder="Nama item" required />
          </div>
          <div class="field">
            <label style="font-size:11.5px;">Kode / Kategori</label>
            <input class="input it-cat" style="min-height:38px; font-size:13.5px;" data-idx="${idx}" value="${esc(it.category)}" placeholder="Kaos, Polo, Merch..." />
          </div>
          <div class="field">
            <label style="font-size:11.5px;">Keterangan Item</label>
            <input class="input it-notes" style="min-height:38px; font-size:13.5px;" data-idx="${idx}" value="${esc(it.notes)}" placeholder="Warna, ukuran, dll." />
          </div>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.it-product').forEach((sel) => {
      sel.addEventListener('change', () => {
        const i = Number(sel.dataset.idx);
        const opt = sel.selectedOptions[0];
        if (opt && opt.value) {
          items[i].product_id = Number(opt.value);
          items[i].item_code = opt.dataset.code || '';
          items[i].item_name = opt.dataset.name || '';
          items[i].category = opt.dataset.cat || '';
          items[i].unit_price = Number(opt.dataset.price) || 0;
          items[i].hpp_unit = Number(opt.dataset.hpp) || 0;
          renderItems();
        }
      });
    });

    container.querySelectorAll('.it-qty').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.idx);
        items[i].qty = Math.max(1, parseIntInput(inp.value) || 1);
        dialog.querySelector(`#it-sub-${i}`).textContent = rp(items[i].qty * items[i].unit_price);
        updateSummary();
      });
    });
    container.querySelectorAll('.it-price').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.idx);
        items[i].unit_price = Math.max(0, parseIntInput(inp.value) || 0);
        dialog.querySelector(`#it-sub-${i}`).textContent = rp(items[i].qty * items[i].unit_price);
        updateSummary();
      });
    });
    container.querySelectorAll('.it-name').forEach((inp) => {
      inp.addEventListener('input', () => { items[Number(inp.dataset.idx)].item_name = inp.value; });
    });
    container.querySelectorAll('.it-cat').forEach((inp) => {
      inp.addEventListener('input', () => { items[Number(inp.dataset.idx)].category = inp.value; });
    });
    container.querySelectorAll('.it-notes').forEach((inp) => {
      inp.addEventListener('input', () => { items[Number(inp.dataset.idx)].notes = inp.value; });
    });
    container.querySelectorAll('.it-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (items.length <= 1) return;
        items.splice(Number(btn.dataset.idx), 1);
        renderItems();
      });
    });

    updateSummary();
  }

  dialog.querySelector('#tx-add-item').addEventListener('click', () => {
    items.push({
      product_id: '',
      item_code: '',
      item_name: '',
      category: '',
      notes: '',
      qty: 1,
      unit_price: 0,
      hpp_unit: 0,
    });
    renderItems();
  });

  dialog.querySelector('#tx-cancel').addEventListener('click', close);

  dialog.querySelector('#tx-save').addEventListener('click', async () => {
    const payload = {
      invoice_no: dialog.querySelector('#tx-invoice').value.trim(),
      transaction_date: dialog.querySelector('#tx-date').value,
      customer_id: custSelect.value ? Number(custSelect.value) : null,
      customer_name: custNameInput.value.trim(),
      company_name: companyInput.value.trim(),
      order_status: dialog.querySelector('#tx-status').value,
      notes: dialog.querySelector('#tx-notes').value.trim(),
      items,
    };

    if (!payload.invoice_no || !payload.customer_name) {
      toast('No. invoice dan nama pemesan wajib diisi', 'error');
      return;
    }
    if (items.some((i) => !i.item_name.trim())) {
      toast('Semua baris item wajib memiliki nama pesanan', 'error');
      return;
    }

    const saveBtn = dialog.querySelector('#tx-save');
    saveBtn.disabled = true;

    try {
      if (!isEdit) {
        const res = await api.post('/api/transactions', payload);
        toast(`Invoice ${res.data.invoice_no} berhasil disimpan`, 'success');
        close();
        if (onSaved) await onSaved(res.data);
      } else {
        const prev = (await api.post(`/api/transactions/${existing.id}/preview`, payload)).data;
        const rows = [
          { label: 'Total Qty', oldValue: `${num(prev.old_qty)} pcs`, newValue: `${num(prev.new_qty)} pcs` },
          {
            label: 'Total Transaksi',
            oldValue: rp(prev.old_amount),
            newValue: rp(prev.new_amount),
            highlight: prev.new_amount !== prev.old_amount ? 'success' : '',
          },
          { label: 'Status Pembayaran', oldValue: prev.old_payment_status, newValue: prev.new_payment_status },
          { label: 'Total Biaya Barang (HPP)', oldValue: rp(prev.old_goods_cost), newValue: rp(prev.new_goods_cost) },
          {
            label: 'Profit',
            oldValue: rp(prev.old_profit),
            newValue: rp(prev.new_profit),
            highlight: prev.new_profit < 0 ? 'danger' : '',
          },
        ];
        if (prev.sisihan_preview) {
          rows.push({
            label: 'Total Sisihan (7 Pos)',
            oldValue: rp(prev.sisihan_preview.old_total),
            newValue: rp(prev.sisihan_preview.new_total),
          });
        }

        await openImpactConfirmModal({
          title: `Pratinjau Edit ${prev.invoice_no}`,
          rows,
          warnings: prev.warnings || [],
          onConfirm: async (reason) => {
            const res = await api.put(`/api/transactions/${existing.id}`, { ...payload, reason });
            toast(`Transaksi ${res.data.invoice_no} diperbarui & tercatat di log`, 'success');
            if (onSaved) await onSaved(res.data);
          },
        });
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  renderItems();
}
