import {
  json,
  badRequest,
  notFound,
  toInt,
  nowIso,
  formatRp,
  parseBody,
  writeAuditLog,
  computePayoutStatus,
  getAccountBalances,
  getTransactionDetail,
} from '../db.js';

export async function handlePayoutRoutes(request, env, path, method) {
  const db = env.DB;

  // PREVIEW PAYOUT SAVE/EDIT
  const previewMatch = path.match(/^\/api\/transactions\/(\d+)\/payouts\/preview$/);
  if (previewMatch && method === 'POST') {
    const txId = Number(previewMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const slot = Number(body.slot);
    if (slot !== 1 && slot !== 2) return badRequest('Slot payout harus 1 atau 2');

    const amount = Math.max(0, toInt(body.amount));
    const accountId = Number(body.account_id);
    const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
    if (!account) return badRequest('Rekening sumber tidak valid');

    const existing = tx.payouts.find((p) => p.slot === slot);
    const otherPaid = tx.payouts
      .filter((p) => p.slot !== slot)
      .reduce((s, p) => s + toInt(p.amount), 0);
    const newTotal = otherPaid + amount;
    const newStatus = computePayoutStatus(tx.total_goods_cost, newTotal);
    const balances = await getAccountBalances(db);
    const balanceMap = new Map(balances.map((b) => [b.id, b]));

    const mutasiEffects = [];
    const warnings = [];
    if (existing) {
      if (existing.account_id !== accountId) {
        mutasiEffects.push(
          `Baris koreksi MASUK kembali ${formatRp(existing.amount)} ke ${existing.account_name} (saldo menjadi ${formatRp(toInt(balanceMap.get(existing.account_id)?.balance) + toInt(existing.amount))})`
        );
        mutasiEffects.push(
          `Baris koreksi KELUAR ${formatRp(amount)} dari ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) - amount)})`
        );
      } else {
        const delta = amount - toInt(existing.amount);
        if (delta !== 0) {
          mutasiEffects.push(
            `Baris koreksi ${delta > 0 ? 'KELUAR' : 'MASUK'} ${formatRp(Math.abs(delta))} pada ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) - delta)})`
          );
        }
      }
    } else if (amount > 0) {
      mutasiEffects.push(
        `Baris baru KELUAR ${formatRp(amount)} dari ${account.name} (saldo menjadi ${formatRp(toInt(balanceMap.get(accountId)?.balance) - amount)})`
      );
    }

    if (newStatus === 'lebih') {
      warnings.push(
        `Total payout (${formatRp(newTotal)}) melebihi total biaya barang (${formatRp(tx.total_goods_cost)}).`
      );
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
        target_goods_cost: tx.total_goods_cost,
        old_total_payout: tx.total_payout,
        new_total_payout: newTotal,
        old_status: tx.payout_status,
        new_status: newStatus,
        sisa: tx.total_goods_cost - newTotal,
        mutasi_effects: mutasiEffects,
        warnings,
      },
    });
  }

  // SAVE / EDIT PAYOUT
  const saveMatch = path.match(/^\/api\/transactions\/(\d+)\/payouts$/);
  if (saveMatch && method === 'POST') {
    const txId = Number(saveMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const slot = Number(body.slot);
    if (slot !== 1 && slot !== 2) return badRequest('Slot payout harus 1 atau 2');

    const amount = Math.max(0, toInt(body.amount));
    const accountId = Number(body.account_id);
    const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
    if (!account) return badRequest('Rekening sumber wajib dipilih');

    const existing = tx.payouts.find((p) => p.slot === slot);
    const reason = String(body.reason || '').trim();
    if (existing && !reason) {
      return badRequest('Alasan perubahan wajib diisi saat mengedit payout vendor yang sudah tersimpan');
    }
    if (!existing && amount <= 0) {
      return badRequest('Nominal payout harus lebih dari Rp 0');
    }

    const label = `Payout ${slot}`;
    const vendorName = String(body.vendor_name ?? existing?.vendor_name ?? '').trim();
    const paidAt = String(body.paid_at || nowIso()).trim();
    const notes = String(body.notes || '').trim();
    const ts = nowIso();

    let payoutId;
    if (existing) {
      payoutId = existing.id;
      await db
        .prepare(
          `UPDATE payouts
           SET vendor_name = ?, amount = ?, paid_at = ?, account_id = ?, account_name = ?, notes = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(vendorName, amount, paidAt, account.id, account.name, notes, ts, payoutId)
        .run();

      if (existing.account_id !== account.id) {
        if (toInt(existing.amount) > 0) {
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, 'in', ?, 'koreksi_payout', 'payout', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              existing.account_id,
              existing.account_name,
              toInt(existing.amount),
              payoutId,
              tx.invoice_no,
              `Koreksi balik ${label} ${tx.invoice_no} (${existing.account_name} → ${account.name})`,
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
               VALUES (?, ?, ?, 'out', ?, 'koreksi_payout', 'payout', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              account.id,
              account.name,
              amount,
              payoutId,
              tx.invoice_no,
              `Koreksi bayar ${label} ${tx.invoice_no} dari ${account.name}`,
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
               VALUES (?, ?, ?, ?, ?, 'koreksi_payout', 'payout', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              account.id,
              account.name,
              delta > 0 ? 'out' : 'in',
              Math.abs(delta),
              payoutId,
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
          `INSERT INTO payouts
           (transaction_id, slot, label, vendor_name, amount, paid_at, account_id, account_name, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(txId, slot, label, vendorName, amount, paidAt, account.id, account.name, notes, ts, ts)
        .run();
      payoutId = res.meta.last_row_id;

      await db
        .prepare(
          `INSERT INTO main_mutations
           (mutated_at, account_id, account_name, direction, amount, category,
            ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, 'out', ?, 'payout_vendor', 'payout', ?, ?, ?, 0, '', ?)`
        )
        .bind(
          paidAt,
          account.id,
          account.name,
          amount,
          payoutId,
          tx.invoice_no,
          `${label}${vendorName ? ' ' + vendorName : ' vendor'} ${tx.invoice_no}${notes ? ' (' + notes + ')' : ''}`,
          ts
        )
        .run();
    }

    const updated = await getTransactionDetail(db, txId);
    await writeAuditLog(db, {
      menu: 'payout',
      entity_type: 'payout',
      entity_id: payoutId,
      invoice_no: tx.invoice_no,
      action: existing ? 'adjust' : 'create',
      old_value: existing
        ? { slot, vendor_name: existing.vendor_name, amount: existing.amount, account_name: existing.account_name, payout_status: tx.payout_status }
        : null,
      new_value: { slot, vendor_name: vendorName, amount, account_name: account.name, payout_status: updated.payout_status },
      impact_summary: existing
        ? `${label} diubah ${formatRp(existing.amount)} (${existing.account_name}) → ${formatRp(amount)} (${account.name}). Status: ${tx.payout_status} → ${updated.payout_status}`
        : `${label} ${formatRp(amount)} keluar dari ${account.name}. Status: ${updated.payout_status}`,
      reason: reason || `Pencatatan ${label} vendor`,
    });

    return json({ data: updated }, existing ? 200 : 201);
  }

  return null;
}
