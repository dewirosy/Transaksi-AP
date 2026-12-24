import {
  json,
  badRequest,
  notFound,
  toInt,
  nowIso,
  formatRp,
  parseBody,
  writeAuditLog,
  computePaymentStatus,
  getAccountBalances,
  getTransactionDetail,
} from '../db.js';

export async function handlePaymentRoutes(request, env, path, method) {
  const db = env.DB;

  // PREVIEW PAYMENT SAVE/EDIT
  const previewMatch = path.match(/^\/api\/transactions\/(\d+)\/payments\/preview$/);
  if (previewMatch && method === 'POST') {
    const txId = Number(previewMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const slot = Number(body.slot);
    if (slot !== 1 && slot !== 2) return badRequest('Slot pembayaran harus 1 (DP) atau 2 (Pelunasan)');

    const amount = Math.max(0, toInt(body.amount));
    const accountId = Number(body.account_id);
    const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
    if (!account) return badRequest('Rekening tujuan tidak valid');

    const existing = tx.payments.find((p) => p.slot === slot);
    const otherPaid = tx.payments
      .filter((p) => p.slot !== slot)
      .reduce((s, p) => s + toInt(p.amount), 0);

    const newTotalPaid = otherPaid + amount;
    const newStatus = computePaymentStatus(tx.total_amount, newTotalPaid);
    const balances = await getAccountBalances(db);
    const balanceMap = new Map(balances.map((b) => [b.id, b]));

    const warnings = [];
    const mutasiEffects = [];

    if (existing) {
      if (existing.account_id !== accountId) {
        const oldAcc = balanceMap.get(existing.account_id);
        mutasiEffects.push(
          `Baris koreksi KELUAR ${formatRp(existing.amount)} dari ${existing.account_name} (saldo menjadi ${formatRp(toInt(oldAcc?.balance) - toInt(existing.amount))})`
        );
        mutasiEffects.push(
          `Baris koreksi MASUK ${formatRp(amount)} ke ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) + amount)})`
        );
        warnings.push(`Metode bayar berubah dari ${existing.account_name} → ${account.name}. Mutasi lama tetap disimpan dan ditambah 2 baris penyesuaian.`);
      } else {
        const delta = amount - toInt(existing.amount);
        if (delta !== 0) {
          const dir = delta > 0 ? 'MASUK' : 'KELUAR';
          mutasiEffects.push(
            `Baris koreksi ${dir} ${formatRp(Math.abs(delta))} pada ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) + delta)})`
          );
        }
      }
    } else if (amount > 0) {
      mutasiEffects.push(
        `Baris baru MASUK ${formatRp(amount)} pada ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) + amount)})`
      );
    }

    if (newStatus === 'lebih') {
      warnings.push(`Total pembayaran melebihi nilai invoice sebesar ${formatRp(newTotalPaid - tx.total_amount)} (status: lebih).`);
    }

    return json({
      data: {
        invoice_no: tx.invoice_no,
        slot,
        is_edit: Boolean(existing),
        old_amount: existing ? toInt(existing.amount) : 0,
        new_amount: amount,
        old_account_name: existing ? existing.account_name : null,
        new_account_name: account.name,
        old_total_paid: tx.total_paid,
        new_total_paid: newTotalPaid,
        old_status: tx.payment_status,
        new_status: newStatus,
        sisa: tx.total_amount - newTotalPaid,
        mutasi_effects: mutasiEffects,
        warnings,
      },
    });
  }

  // SAVE / EDIT PAYMENT (SLOT 1 OR 2)
  const saveMatch = path.match(/^\/api\/transactions\/(\d+)\/payments$/);
  if (saveMatch && method === 'POST') {
    const txId = Number(saveMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const slot = Number(body.slot);
    if (slot !== 1 && slot !== 2) return badRequest('Slot pembayaran harus 1 (DP) atau 2 (Pelunasan)');

    const amount = Math.max(0, toInt(body.amount));
    const accountId = Number(body.account_id);
    const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
    if (!account) return badRequest('Rekening tujuan (BCA / BPD Bali / Tunai) wajib dipilih');

    const existing = tx.payments.find((p) => p.slot === slot);
    const reason = String(body.reason || '').trim();
    if (existing && !reason) {
      return badRequest('Alasan perubahan wajib diisi saat mengedit pembayaran yang sudah tersimpan');
    }
    if (!existing && amount <= 0) {
      return badRequest('Nominal pembayaran harus lebih dari Rp 0');
    }

    const label = slot === 1 ? 'DP' : 'Pelunasan';
    const paidAt = String(body.paid_at || nowIso()).trim();
    const notes = String(body.notes || '').trim();
    const ts = nowIso();

    let paymentId;
    if (existing) {
      paymentId = existing.id;
      await db
        .prepare(
          `UPDATE payments
           SET amount = ?, paid_at = ?, account_id = ?, account_name = ?, notes = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(amount, paidAt, account.id, account.name, notes, ts, paymentId)
        .run();

      // Mutasi penyesuaian / koreksi (tanpa menghapus baris lama)
      if (existing.account_id !== account.id) {
        if (toInt(existing.amount) > 0) {
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, 'out', ?, 'koreksi_pembayaran', 'payment', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              existing.account_id,
              existing.account_name,
              toInt(existing.amount),
              paymentId,
              tx.invoice_no,
              `Koreksi pindah rekening ${label} ${tx.invoice_no} (${existing.account_name} → ${account.name})`,
              reason,
              ts
            )
            .run();
        }
        if (amount > 0) {
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, 'in', ?, 'koreksi_pembayaran', 'payment', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              account.id,
              account.name,
              amount,
              paymentId,
              tx.invoice_no,
              `Koreksi terima ${label} ${tx.invoice_no} di ${account.name} (pindahan dari ${existing.account_name})`,
              reason,
              ts
            )
            .run();
        }
      } else {
        const delta = amount - toInt(existing.amount);
        if (delta !== 0) {
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, ?, ?, 'koreksi_pembayaran', 'payment', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              account.id,
              account.name,
              delta > 0 ? 'in' : 'out',
              Math.abs(delta),
              paymentId,
              tx.invoice_no,
              `Koreksi nominal ${label} ${tx.invoice_no} (${formatRp(existing.amount)} → ${formatRp(amount)})`,
              reason,
              ts
            )
            .run();
        }
      }
    } else {
      const res = await db
        .prepare(
          `INSERT INTO payments (transaction_id, slot, label, amount, paid_at, account_id, account_name, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(txId, slot, label, amount, paidAt, account.id, account.name, notes, ts, ts)
        .run();
      paymentId = res.meta.last_row_id;

      await db
        .prepare(
          `INSERT INTO main_mutations
           (mutated_at, account_id, account_name, direction, amount, category,
            ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, 'in', ?, 'pembayaran_pelanggan', 'payment', ?, ?, ?, 0, '', ?)`
        )
        .bind(
          paidAt,
          account.id,
          account.name,
          amount,
          paymentId,
          tx.invoice_no,
          `${label} pembayaran pelanggan - ${tx.company_name || tx.customer_name}${notes ? ' (' + notes + ')' : ''}`,
          ts
        )
        .run();
    }

    const updated = await getTransactionDetail(db, txId);
    await writeAuditLog(db, {
      menu: 'pembayaran',
      entity_type: 'payment',
      entity_id: paymentId,
      invoice_no: tx.invoice_no,
      action: existing ? 'adjust' : 'create',
      old_value: existing
        ? { slot, label, amount: existing.amount, account_name: existing.account_name, payment_status: tx.payment_status }
        : null,
      new_value: { slot, label, amount, account_name: account.name, payment_status: updated.payment_status },
      impact_summary: existing
        ? `${label} diubah ${formatRp(existing.amount)} (${existing.account_name}) → ${formatRp(amount)} (${account.name}). Status: ${tx.payment_status} → ${updated.payment_status}`
        : `${label} ${formatRp(amount)} masuk ${account.name}. Status: ${updated.payment_status}`,
      reason: reason || `Pencatatan ${label} pelanggan`,
    });

    return json({ data: updated }, existing ? 200 : 201);
  }

  return null;
}
