import { api } from '../api.js';
import { esc, rp, parseIntInput } from '../format.js';
import { openModal, toast } from '../components.js';

export async function renderMasterView(root, { state, loadMeta }) {
  let activeTab = ['pelanggan', 'produk', 'rekening', 'sisihan'].includes(state.subTab) ? state.subTab : 'pelanggan';

  root.innerHTML = `
    <div class="section-stack">
      <div class="toolbar">
        <div class="tabs" role="tablist">
          <button class="tab-btn ${activeTab === 'pelanggan' ? 'active' : ''}" data-tab="pelanggan" type="button">Pelanggan</button>
          <button class="tab-btn ${activeTab === 'produk' ? 'active' : ''}" data-tab="produk" type="button">Produk</button>
          <button class="tab-btn ${activeTab === 'rekening' ? 'active' : ''}" data-tab="rekening" type="button">Rekening (Kas/Bank)</button>
          <button class="tab-btn ${activeTab === 'sisihan' ? 'active' : ''}" data-tab="sisihan" type="button">Konfigurasi 7 Pos Sisihan</button>
        </div>
      </div>
      <div id="master-tab-root"></div>
    </div>
  `;

  const tabRoot = root.querySelector('#master-tab-root');

  async function renderTab() {
    state.subTab = activeTab;
    root.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));

    if (activeTab === 'pelanggan') await renderCustomers();
    else if (activeTab === 'produk') await renderProducts();
    else if (activeTab === 'rekening') await renderAccounts();
    else await renderSisihanConfig();
  }

  async function renderCustomers() {
    const { data: rows } = await api.get('/api/customers');
    state.customers = rows || [];

    tabRoot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Master Pelanggan</h2>
            <p class="card-subtitle">Sumber dropdown nama pemesan &amp; perusahaan di menu Transaksi</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-cust" type="button">+ Pelanggan</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Nama Pemesan</th>
                <th>Perusahaan</th>
                <th>Kontak</th>
                <th>Alamat</th>
                <th>Status</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (c) => `
                <tr>
                  <td class="fw-700">${esc(c.name)}</td>
                  <td>${esc(c.company_name || '-')}</td>
                  <td class="mono" style="font-size:13px;">${esc(c.contact || '-')}</td>
                  <td style="font-size:13px;">${esc(c.address || '-')}</td>
                  <td>${c.is_active ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-neutral">Nonaktif</span>'}</td>
                  <td style="text-align:right;"><button class="btn btn-secondary btn-sm btn-edit-cust" data-id="${c.id}" type="button">Edit</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    tabRoot.querySelector('#btn-add-cust').addEventListener('click', () => openCustomerModal(null));
    tabRoot.querySelectorAll('.btn-edit-cust').forEach((btn) => {
      btn.addEventListener('click', () => openCustomerModal(rows.find((r) => r.id === Number(btn.dataset.id))));
    });
  }

  function openCustomerModal(existing) {
    const isEdit = Boolean(existing);
    const { dialog, close } = openModal({
      title: isEdit ? `Edit Pelanggan: ${existing.name}` : 'Tambah Pelanggan Baru',
      size: 'sm',
      bodyHtml: `
        <form class="section-stack" style="gap:12px;">
          <div class="field"><label>Nama Pemesan <span class="text-danger">*</span></label><input id="mc-name" class="input" value="${esc(existing?.name || '')}" required /></div>
          <div class="field"><label>Nama Perusahaan</label><input id="mc-company" class="input" value="${esc(existing?.company_name || '')}" /></div>
          <div class="field"><label>Kontak (WA / Telp / Email)</label><input id="mc-contact" class="input" value="${esc(existing?.contact || '')}" /></div>
          <div class="field"><label>Alamat</label><textarea id="mc-address" class="textarea" rows="2">${esc(existing?.address || '')}</textarea></div>
          ${isEdit ? `<div class="field"><label>Alasan Perubahan <span class="text-danger">*</span></label><input id="mc-reason" class="input" placeholder="Wajib diisi untuk audit log" required /></div>` : ''}
        </form>
      `,
      footerHtml: `<button class="btn btn-secondary" id="mc-cancel" type="button">Batal</button><button class="btn btn-primary" id="mc-save" type="button">Simpan</button>`,
    });
    dialog.querySelector('#mc-cancel').addEventListener('click', close);
    dialog.querySelector('#mc-save').addEventListener('click', async () => {
      const payload = {
        name: dialog.querySelector('#mc-name').value.trim(),
        company_name: dialog.querySelector('#mc-company').value.trim(),
        contact: dialog.querySelector('#mc-contact').value.trim(),
        address: dialog.querySelector('#mc-address').value.trim(),
        ...(isEdit ? { reason: dialog.querySelector('#mc-reason').value.trim() } : {}),
      };
      try {
        if (isEdit) await api.put(`/api/customers/${existing.id}`, payload);
        else await api.post('/api/customers', payload);
        toast('Data pelanggan tersimpan', 'success');
        close();
        await loadMeta();
        await renderCustomers();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function renderProducts() {
    const { data: rows } = await api.get('/api/products');
    state.products = rows || [];

    tabRoot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Master Produk</h2>
            <p class="card-subtitle">Kode, nama, kategori, harga satuan default, dan HPP satuan default</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-prod" type="button">+ Produk</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama Produk</th>
                <th>Kategori</th>
                <th class="num">Harga Default</th>
                <th class="num">HPP Default</th>
                <th>Status</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (p) => `
                <tr>
                  <td class="mono fw-700">${esc(p.code)}</td>
                  <td class="fw-600">${esc(p.name)}</td>
                  <td><span class="badge badge-neutral">${esc(p.category || '-')}</span></td>
                  <td class="num mono">${rp(p.default_price)}</td>
                  <td class="num mono text-secondary">${rp(p.default_hpp)}</td>
                  <td>${p.is_active ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-neutral">Nonaktif</span>'}</td>
                  <td style="text-align:right;"><button class="btn btn-secondary btn-sm btn-edit-prod" data-id="${p.id}" type="button">Edit</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    tabRoot.querySelector('#btn-add-prod').addEventListener('click', () => openProductModal(null));
    tabRoot.querySelectorAll('.btn-edit-prod').forEach((btn) => {
      btn.addEventListener('click', () => openProductModal(rows.find((r) => r.id === Number(btn.dataset.id))));
    });
  }

  function openProductModal(existing) {
    const isEdit = Boolean(existing);
    const { dialog, close } = openModal({
      title: isEdit ? `Edit Produk: ${existing.code}` : 'Tambah Produk Baru',
      size: 'sm',
      bodyHtml: `
        <form class="section-stack" style="gap:12px;">
          <div class="form-grid">
            <div class="field"><label>Kode Produk <span class="text-danger">*</span></label><input id="mp-code" class="input input-mono" value="${esc(existing?.code || '')}" placeholder="KAO-06" required /></div>
            <div class="field"><label>Kategori</label><input id="mp-cat" class="input" value="${esc(existing?.category || '')}" placeholder="Kaos, Polo, Merch" /></div>
          </div>
          <div class="field"><label>Nama Produk <span class="text-danger">*</span></label><input id="mp-name" class="input" value="${esc(existing?.name || '')}" required /></div>
          <div class="form-grid">
            <div class="field"><label>Harga Satuan Default</label><div class="input-prefix-wrap"><span class="input-prefix">Rp</span><input id="mp-price" class="input input-mono" type="number" min="0" step="1000" value="${existing?.default_price ?? 0}" /></div></div>
            <div class="field"><label>HPP Satuan Default</label><div class="input-prefix-wrap"><span class="input-prefix">Rp</span><input id="mp-hpp" class="input input-mono" type="number" min="0" step="1000" value="${existing?.default_hpp ?? 0}" /></div></div>
          </div>
          ${isEdit ? `<div class="field"><label>Alasan Perubahan <span class="text-danger">*</span></label><input id="mp-reason" class="input" placeholder="Wajib diisi untuk audit log" required /></div>` : ''}
        </form>
      `,
      footerHtml: `<button class="btn btn-secondary" id="mp-cancel" type="button">Batal</button><button class="btn btn-primary" id="mp-save" type="button">Simpan</button>`,
    });
    dialog.querySelector('#mp-cancel').addEventListener('click', close);
    dialog.querySelector('#mp-save').addEventListener('click', async () => {
      const payload = {
        code: dialog.querySelector('#mp-code').value.trim(),
        name: dialog.querySelector('#mp-name').value.trim(),
        category: dialog.querySelector('#mp-cat').value.trim(),
        default_price: parseIntInput(dialog.querySelector('#mp-price').value),
        default_hpp: parseIntInput(dialog.querySelector('#mp-hpp').value),
        ...(isEdit ? { reason: dialog.querySelector('#mp-reason').value.trim() } : {}),
      };
      try {
        if (isEdit) await api.put(`/api/products/${existing.id}`, payload);
        else await api.post('/api/products', payload);
        toast('Data produk tersimpan', 'success');
        close();
        await loadMeta();
        await renderProducts();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function renderAccounts() {
    const { data: rows } = await api.get('/api/accounts');
    state.accounts = rows || [];

    tabRoot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Master Rekening (Kas / Bank)</h2>
            <p class="card-subtitle">BCA, BPD Bali, dan Tunai beserta saldo awal &amp; saldo berjalan</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Nama Rekening</th>
                <th>No. Rekening / Pemilik</th>
                <th class="num">Saldo Awal</th>
                <th class="num">Saldo Saat Ini</th>
                <th>Status</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (a) => `
                <tr>
                  <td class="fw-700">${esc(a.name)}</td>
                  <td>
                    <div class="mono" style="font-size:13px;">${esc(a.account_number || '-')}</div>
                    <div class="text-muted" style="font-size:12px;">${esc(a.holder_name || '-')}</div>
                  </td>
                  <td class="num mono">${rp(a.opening_balance)}</td>
                  <td class="num mono fw-700">${rp(a.balance)}</td>
                  <td>${a.is_active ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-neutral">Nonaktif</span>'}</td>
                  <td style="text-align:right;"><button class="btn btn-secondary btn-sm btn-edit-acc" data-id="${a.id}" type="button">Edit</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    tabRoot.querySelectorAll('.btn-edit-acc').forEach((btn) => {
      const acc = rows.find((r) => r.id === Number(btn.dataset.id));
      btn.addEventListener('click', () => {
        const { dialog, close } = openModal({
          title: `Edit Rekening: ${acc.name}`,
          size: 'sm',
          bodyHtml: `
            <form class="section-stack" style="gap:12px;">
              <div class="field"><label>No. Rekening</label><input id="ma-num" class="input input-mono" value="${esc(acc.account_number)}" /></div>
              <div class="field"><label>Atas Nama</label><input id="ma-holder" class="input" value="${esc(acc.holder_name)}" /></div>
              <div class="field"><label>Saldo Awal</label><div class="input-prefix-wrap"><span class="input-prefix">Rp</span><input id="ma-open" class="input input-mono" type="number" step="1000" value="${acc.opening_balance}" /></div></div>
              <div class="field"><label>Alasan Perubahan <span class="text-danger">*</span></label><input id="ma-reason" class="input" placeholder="Wajib diisi untuk audit log" required /></div>
            </form>
          `,
          footerHtml: `<button class="btn btn-secondary" id="ma-cancel" type="button">Batal</button><button class="btn btn-primary" id="ma-save" type="button">Simpan</button>`,
        });
        dialog.querySelector('#ma-cancel').addEventListener('click', close);
        dialog.querySelector('#ma-save').addEventListener('click', async () => {
          try {
            await api.put(`/api/accounts/${acc.id}`, {
              account_number: dialog.querySelector('#ma-num').value.trim(),
              holder_name: dialog.querySelector('#ma-holder').value.trim(),
              opening_balance: parseIntInput(dialog.querySelector('#ma-open').value),
              reason: dialog.querySelector('#ma-reason').value.trim(),
            });
            toast('Rekening diperbarui & tercatat di log', 'success');
            close();
            await loadMeta();
            await renderAccounts();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    });
  }

  async function renderSisihanConfig() {
    const { data: rows } = await api.get('/api/sisihan-categories');
    const totalPct = rows.reduce((s, r) => s + Number(r.percentage || 0), 0);

    tabRoot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Konfigurasi 7 Pos Sisihan</h2>
            <p class="card-subtitle">Total persentase alokasi saat ini: <strong class="mono">${totalPct}%</strong> dari Profit</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Pos Sisihan</th>
                <th>Deskripsi</th>
                <th class="num">Persentase</th>
                <th class="num">Total Isian</th>
                <th class="num">Pending</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (c) => `
                <tr>
                  <td class="fw-700">${esc(c.name)}</td>
                  <td class="text-secondary" style="font-size:13px;">${esc(c.description || '-')}</td>
                  <td class="num mono fw-700">${esc(c.percentage)}%</td>
                  <td class="num mono">${rp(c.total_isian)}</td>
                  <td class="num mono ${c.pending < 0 ? 'text-danger' : 'text-success'}">${rp(c.pending)}</td>
                  <td style="text-align:right;"><button class="btn btn-secondary btn-sm btn-edit-scat" data-id="${c.id}" type="button">Ubah %</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    tabRoot.querySelectorAll('.btn-edit-scat').forEach((btn) => {
      const cat = rows.find((r) => r.id === Number(btn.dataset.id));
      btn.addEventListener('click', () => {
        const { dialog, close } = openModal({
          title: `Ubah Konfigurasi Pos: ${cat.name}`,
          size: 'sm',
          bodyHtml: `
            <form class="section-stack" style="gap:12px;">
              <div class="callout callout-info"><span>Perubahan persentase berlaku untuk alokasi baru (atau saat Anda menekan <em>Hitung Ulang Sisihan</em> di invoice terkait).</span></div>
              <div class="field"><label>Persentase (%)</label><input id="sc-pct" class="input input-mono" type="number" min="0" max="100" step="0.5" value="${cat.percentage}" /></div>
              <div class="field"><label>Deskripsi</label><input id="sc-desc" class="input" value="${esc(cat.description || '')}" /></div>
              <div class="field"><label>Alasan Perubahan <span class="text-danger">*</span></label><input id="sc-reason" class="input" placeholder="Wajib diisi untuk audit log" required /></div>
            </form>
          `,
          footerHtml: `<button class="btn btn-secondary" id="sc-cancel" type="button">Batal</button><button class="btn btn-primary" id="sc-save" type="button">Simpan</button>`,
        });
        dialog.querySelector('#sc-cancel').addEventListener('click', close);
        dialog.querySelector('#sc-save').addEventListener('click', async () => {
          try {
            await api.put(`/api/sisihan-categories/${cat.id}`, {
              percentage: Number(dialog.querySelector('#sc-pct').value),
              description: dialog.querySelector('#sc-desc').value.trim(),
              reason: dialog.querySelector('#sc-reason').value.trim(),
            });
            toast(`Persentase pos ${cat.name} diperbarui`, 'success');
            close();
            await loadMeta();
            await renderSisihanConfig();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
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
