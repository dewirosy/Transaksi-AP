import { esc, rp } from './format.js';

export function toast(message, type = 'default', duration = 3600) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, duration);
}

export function openModal({ title, bodyHtml, footerHtml = '', size = 'md', onClose = null }) {
  const root = document.getElementById('modal-root');
  const dialog = document.getElementById('modal-dialog');
  dialog.className = `modal-dialog ${size === 'lg' ? 'modal-lg' : size === 'sm' ? 'modal-sm' : ''}`;
  dialog.innerHTML = `
    <div class="modal-header">
      <h2 class="modal-title">${esc(title)}</h2>
      <button class="icon-btn" type="button" id="modal-close-btn" aria-label="Tutup dialog">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="modal-body" id="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-footer" id="modal-footer">${footerHtml}</div>` : ''}
  `;
  root.hidden = false;

  const close = () => {
    root.hidden = true;
    dialog.innerHTML = '';
    if (onClose) onClose();
  };

  dialog.querySelector('#modal-close-btn')?.addEventListener('click', close);
  root.onclick = (e) => {
    if (e.target === root) close();
  };

  return { dialog, close };
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  const dialog = document.getElementById('modal-dialog');
  root.hidden = true;
  dialog.innerHTML = '';
}

/**
 * Dialog wajib untuk edit pasca-simpan:
 * menampilkan pratinjau dampak (nilai lama -> baru, efek mutasi, peringatan saldo minus)
 * serta input alasan perubahan yang wajib diisi.
 */
export function openImpactConfirmModal({
  title = 'Pratinjau Dampak & Alasan Perubahan',
  rows = [],
  mutasiEffects = [],
  warnings = [],
  dangerWarning = false,
  confirmLabel = 'Simpan Perubahan & Catat Log',
  reasonPlaceholder = 'Contoh: Revisi jumlah pesanan sesuai konfirmasi WhatsApp pelanggan',
  onConfirm,
}) {
  return new Promise((resolve) => {
    const warningsHtml = warnings
      .map(
        (w) =>
          `<div class="callout ${/MINUS/i.test(w) ? 'callout-danger' : 'callout-warning'}">
            <strong>${/MINUS/i.test(w) ? '⚠️ Peringatan:' : 'Catatan:'}</strong>
            <span>${esc(w)}</span>
          </div>`
      )
      .join('');

    const diffRowsHtml = rows
      .map(
        (r) => `
        <tr>
          <td class="fw-600">${esc(r.label)}</td>
          <td class="num mono text-muted">${esc(r.oldValue)}</td>
          <td class="num mono fw-700 ${r.highlight === 'danger' ? 'text-danger' : r.highlight === 'success' ? 'text-success' : ''}">${esc(r.newValue)}</td>
        </tr>`
      )
      .join('');

    const effectsHtml =
      mutasiEffects.length > 0
        ? `<div class="callout callout-info">
            <div>
              <strong>Dampak ke Mutasi (Append-only / Baris Koreksi):</strong>
              <ul style="margin:6px 0 0 18px; padding:0;">
                ${mutasiEffects.map((e) => `<li>${esc(e)}</li>`).join('')}
              </ul>
            </div>
          </div>`
        : '';

    const { dialog, close } = openModal({
      title,
      size: 'md',
      bodyHtml: `
        ${warningsHtml}
        ${
          rows.length > 0
            ? `<div class="table-wrap">
                <table class="diff-table">
                  <thead>
                    <tr>
                      <th>Komponen</th>
                      <th style="text-align:right;">Nilai Lama</th>
                      <th style="text-align:right;">Nilai Baru</th>
                    </tr>
                  </thead>
                  <tbody>${diffRowsHtml}</tbody>
                </table>
              </div>`
            : ''
        }
        ${effectsHtml}
        <div class="field">
          <label for="impact-reason-input">Alasan Perubahan <span class="text-danger">*</span></label>
          <textarea
            id="impact-reason-input"
            class="textarea"
            rows="3"
            placeholder="${esc(reasonPlaceholder)}"
            required
          ></textarea>
          <span class="hint">Alasan ini wajib diisi dan akan disimpan permanen ke Audit Log &amp; baris koreksi mutasi.</span>
        </div>
        <div id="impact-reason-error" class="text-danger fw-600" style="font-size:13px;" hidden></div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" type="button" id="impact-cancel-btn">Batal</button>
        <button class="btn ${dangerWarning ? 'btn-danger' : 'btn-primary'}" type="button" id="impact-confirm-btn">${esc(confirmLabel)}</button>
      `,
    });

    const reasonInput = dialog.querySelector('#impact-reason-input');
    const errEl = dialog.querySelector('#impact-reason-error');
    const confirmBtn = dialog.querySelector('#impact-confirm-btn');
    setTimeout(() => reasonInput?.focus(), 60);

    dialog.querySelector('#impact-cancel-btn')?.addEventListener('click', () => {
      close();
      resolve(false);
    });

    confirmBtn?.addEventListener('click', async () => {
      const reason = reasonInput.value.trim();
      if (!reason) {
        errEl.textContent = 'Alasan perubahan wajib diisi sebelum menyimpan!';
        errEl.hidden = false;
        reasonInput.focus();
        return;
      }
      errEl.hidden = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Menyimpan...';
      try {
        await onConfirm(reason);
        close();
        resolve(true);
      } catch (err) {
        errEl.textContent = err.message || 'Gagal menyimpan perubahan';
        errEl.hidden = false;
        confirmBtn.disabled = false;
        confirmBtn.textContent = confirmLabel;
      }
    });
  });
}

export function renderEmptyState(title, subtitle, actionHtml = '') {
  return `
    <div class="empty-state">
      <div style="font-weight:700; color:var(--text); font-size:15.5px;">${esc(title)}</div>
      <div style="font-size:13.5px; max-width:380px;">${esc(subtitle)}</div>
      ${actionHtml ? `<div style="margin-top:8px;">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderKpiCard({ label, value, meta = '', emphasis = false, alertMinus = false, valueClass = '' }) {
  return `
    <div class="kpi-card ${emphasis ? 'emphasis' : ''} ${alertMinus ? 'alert-minus' : ''}">
      <div class="kpi-label">${esc(label)}</div>
      <div class="kpi-value ${valueClass}">${esc(value)}</div>
      ${meta ? `<div class="kpi-meta">${meta}</div>` : ''}
    </div>
  `;
}
