import { api } from './api.js';
import { rp, esc } from './format.js';
import { toast } from './components.js';
import { renderDashboardView } from './views/dashboard.js';
import { renderTransactionsView, openTransactionFormModal } from './views/transactions.js';
import { renderPaymentsView } from './views/payments.js';
import { renderCostsView } from './views/costs.js';
import { renderPayoutsView } from './views/payouts.js';
import { renderSisihanView } from './views/sisihan.js';
import { renderMutationsView } from './views/mutations.js';
import { renderMasterView } from './views/master.js';
import { renderAuditView } from './views/audit.js';

export const state = {
  route: 'dashboard',
  subTab: null,
  selectedTxId: null,
  accounts: [],
  customers: [],
  products: [],
  sisihanCategories: [],
  sablonBalance: 0,
  openFlagsCount: 0,
  unpaidCount: 0,
};

const ROUTES = {
  dashboard: { title: 'Ringkasan Bisnis', subtitle: 'Transaksi AP', render: renderDashboardView },
  transaksi: { title: 'Transaksi (Multi-Item)', subtitle: 'Operasional', render: renderTransactionsView },
  pembayaran: { title: 'Pembayaran Pelanggan', subtitle: 'Operasional', render: renderPaymentsView },
  biaya: { title: 'Biaya & Biaya Sablon', subtitle: 'Operasional', render: renderCostsView },
  payout: { title: 'Payout Vendor / Produksi', subtitle: 'Operasional', render: renderPayoutsView },
  sisihan: { title: 'Sisihan (7 Pos)', subtitle: 'Keuangan', render: renderSisihanView },
  mutasi: { title: '3 Mutasi Keuangan', subtitle: 'Keuangan', render: renderMutationsView },
  master: { title: 'Master Data', subtitle: 'Sistem', render: renderMasterView },
  audit: { title: 'Rekonsiliasi & Audit Log', subtitle: 'Sistem', render: renderAuditView },
};

export async function loadMeta() {
  try {
    const [dashRes, custRes, prodRes] = await Promise.all([
      api.get('/api/dashboard'),
      api.get('/api/customers'),
      api.get('/api/products'),
    ]);
    const dash = dashRes.data;
    state.accounts = dash.accounts || [];
    state.sisihanCategories = dash.sisihan_categories || [];
    state.customers = custRes.data || [];
    state.products = prodRes.data || [];
    state.sablonBalance = dash.sablon?.balance ?? 0;
    state.openFlagsCount = (dash.open_flags || []).length;
    state.unpaidCount = dash.kpis?.unpaid_count ?? 0;
    updateBadges();
    setSyncStatus(true);
    return dash;
  } catch (err) {
    setSyncStatus(false, err.message);
    throw err;
  }
}

export function updateBadges() {
  const unpaidEl = document.getElementById('nav-badge-unpaid');
  if (unpaidEl) {
    unpaidEl.hidden = state.unpaidCount <= 0;
    unpaidEl.textContent = state.unpaidCount;
  }

  const sablonEl = document.getElementById('nav-badge-sablon');
  if (sablonEl) {
    sablonEl.hidden = state.sablonBalance >= 0;
  }

  const reconEl = document.getElementById('nav-badge-recon');
  if (reconEl) {
    reconEl.hidden = state.openFlagsCount <= 0;
    reconEl.textContent = state.openFlagsCount;
  }

  const alertBar = document.getElementById('global-alert-bar');
  if (alertBar) {
    if (state.sablonBalance < 0) {
      alertBar.hidden = false;
      alertBar.innerHTML = `
        <span><strong>PERINGATAN SALDO MINUS:</strong> Saldo Mutasi Sablon saat ini <strong>${esc(rp(state.sablonBalance))}</strong>. Segera cek alokasi Biaya Sablon atau belanja workshop.</span>
        <button class="btn btn-danger btn-sm" type="button" id="btn-goto-sablon-alert">Buka Mutasi Sablon</button>
      `;
      alertBar.querySelector('#btn-goto-sablon-alert')?.addEventListener('click', () => {
        navigate('mutasi', { tab: 'sablon' });
      });
    } else {
      alertBar.hidden = true;
      alertBar.innerHTML = '';
    }
  }
}

function setSyncStatus(online, errMsg = '') {
  const el = document.getElementById('sync-status');
  const textEl = document.getElementById('sync-status-text');
  if (!el || !textEl) return;
  if (online && navigator.onLine) {
    el.classList.remove('offline');
    textEl.textContent = 'D1 Terhubung';
    el.title = 'Tersinkron ke Cloudflare D1';
  } else {
    el.classList.add('offline');
    textEl.textContent = navigator.onLine ? 'Gagal Sinkron' : 'Mode Offline';
    el.title = errMsg || 'Tidak dapat terhubung ke server';
  }
}

export function navigate(route, opts = {}) {
  if (!ROUTES[route]) route = 'dashboard';
  state.route = route;
  if (opts.tab !== undefined) state.subTab = opts.tab;
  if (opts.txId !== undefined) state.selectedTxId = opts.txId;

  const hash = `#${route}`;
  if (window.location.hash !== hash) {
    history.pushState(null, '', hash);
  }

  closeSidebar();
  renderCurrentView();
}

export async function renderCurrentView() {
  const routeCfg = ROUTES[state.route] || ROUTES.dashboard;
  document.getElementById('page-title').textContent = routeCfg.title;
  document.getElementById('topbar-subtitle').textContent = routeCfg.subtitle;
  document.title = `${routeCfg.title} — Transaksi AP`;

  document.querySelectorAll('[data-route]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-route') === state.route);
  });

  const root = document.getElementById('view-root');
  root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Memuat ${esc(routeCfg.title)}...</p></div>`;

  try {
    await routeCfg.render(root, { state, navigate, refreshAll: renderCurrentView, loadMeta });
    setSyncStatus(true);
  } catch (err) {
    setSyncStatus(false, err.message);
    root.innerHTML = `
      <div class="card">
        <div class="card-body">
          <div class="callout callout-danger">
            <div>
              <strong>Gagal memuat data:</strong> ${esc(err.message)}
              <div style="margin-top:8px;">
                <button class="btn btn-secondary btn-sm" id="btn-retry-view" type="button">Coba Lagi</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    root.querySelector('#btn-retry-view')?.addEventListener('click', renderCurrentView);
  }
}

function openSidebar() {
  document.getElementById('sidebar')?.classList.add('open');
  const bd = document.getElementById('sidebar-backdrop');
  if (bd) bd.hidden = false;
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  const bd = document.getElementById('sidebar-backdrop');
  if (bd) bd.hidden = true;
}

function setupPwaInstall() {
  let deferredPrompt = null;
  const installBtn = document.getElementById('btn-install-pwa');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });

  installBtn?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.hidden = true;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

async function init() {
  const initialHash = window.location.hash.replace(/^#/, '');
  if (ROUTES[initialHash]) state.route = initialHash;

  document.getElementById('btn-open-sidebar')?.addEventListener('click', openSidebar);
  document.getElementById('btn-close-sidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebar-backdrop')?.addEventListener('click', closeSidebar);

  document.getElementById('btn-refresh')?.addEventListener('click', async () => {
    try {
      await loadMeta();
      await renderCurrentView();
      toast('Data diperbarui dari Cloudflare D1', 'success', 2000);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('btn-quick-new-tx')?.addEventListener('click', async () => {
    closeSidebar();
    try {
      if (state.customers.length === 0 || state.products.length === 0) {
        await loadMeta();
      }
      openTransactionFormModal({
        state,
        onSaved: async (tx) => {
          await loadMeta();
          navigate('transaksi', { txId: tx.id });
        },
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-route]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(link.getAttribute('data-route'));
    });
  });

  window.addEventListener('popstate', () => {
    const h = window.location.hash.replace(/^#/, '');
    state.route = ROUTES[h] ? h : 'dashboard';
    renderCurrentView();
  });

  window.addEventListener('online', () => setSyncStatus(true));
  window.addEventListener('offline', () => setSyncStatus(false, 'Perangkat sedang offline'));

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot && !modalRoot.hidden) {
      modalRoot.hidden = true;
      const modalDialog = document.getElementById('modal-dialog');
      if (modalDialog) modalDialog.innerHTML = '';
    }
  });

  setupPwaInstall();

  try {
    await loadMeta();
  } catch (err) {
    toast(`Koneksi awal: ${err.message}`, 'error');
  }
  renderCurrentView();
}

init();
