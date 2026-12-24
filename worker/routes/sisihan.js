import {
  json,
  badRequest,
  notFound,
  toInt,
  nowIso,
  formatRp,
  parseBody,
  writeAuditLog,
  getSisihanCategoryTotals,
  syncSisihanAllocations,
  getTransactionDetail,
} from '../db.js';

export async function handleSisihanRoutes(request, env, path, method) {
  const db = env.DB;

  // SUMMARY (Total Sisihan, Laba Bersih, 7 Pos, Riwayat Pengambilan, Per Invoice)
  if (path === '/api/sisihan/summary' && method === 'GET') {
    const [categories, totalsRow, withdrawalsRes, allocByTxRes] = await Promise.all([
      getSisihanCategoryTotals(db),
      db
        .prepare(
          `SELECT
            IFNULL((SELECT SUM(total_amount) FROM transactions), 0) AS total_transaksi,
            IFNULL((SELECT SUM(total_cost) FROM transaction_costs), 0) AS total_biaya_saved,
            IFNULL((SELECT SUM(allocated_amount) FROM sisihan_allocations), 0) AS total_sisihan,
            IFNULL((SELECT SUM(amount) FROM sisihan_withdrawals), 0) AS total_diambil`
        )
        .first(),
      db
        .prepare(`SELECT * FROM sisihan_withdrawals ORDER BY withdrawn_at DESC, id DESC LIMIT 100`)
        .all(),
      db
        .prepare(
          `SELECT t.id, t.invoice_no, t.transaction_date, t.customer_name, t.company_name,
                  t.total_amount,
                  IFNULL(tc.total_cost, 0) AS total_cost,
                  IFNULL(tc.profit, 0) AS profit,
                  tc.id AS has_cost,
                  IFNULL((SELECT SUM(sa.allocated_amount) FROM sisihan_allocations sa WHERE sa.transaction_id = t.id), 0) AS total_sisihan,
                  IFNULL((SELECT MAX(sa.needs_reconciliation) FROM sisihan_allocations sa WHERE sa.transaction_id = t.id), 0) AS needs_reconciliation
           FROM transactions t
           LEFT JOIN transaction_costs tc ON tc.transaction_id = t.id
           ORDER BY t.transaction_date DESC, t.id DESC`
        )
        .all(),
    ]);

    const totalTransaksi = toInt(totalsRow?.total_transaksi);
    const totalBiaya = toInt(totalsRow?.total_biaya_saved);
    const totalProfit = totalTransaksi - totalBiaya;
    const totalSisihan = toInt(totalsRow?.total_sisihan);
    const totalDiambil = toInt(totalsRow?.total_diambil);
    const totalPending = totalSisihan - totalDiambil;
    const labaBersih = totalTransaksi - totalBiaya - totalSisihan;

    return json({
      data: {
        summary: {
          total_transaksi: totalTransaksi,
          total_biaya: totalBiaya,
          total_profit: totalProfit,
          total_sisihan: totalSisihan,
          total_diambil: totalDiambil,
          total_pending: totalPending,
          laba_bersih: labaBersih,
        },
        categories,
        withdrawals: withdrawalsRes.results || [],
        by_transaction: (allocByTxRes.results || []).map((r) => ({
          ...r,
          total_amount: toInt(r.total_amount),
          total_cost: toInt(r.total_cost),
          profit: toInt(r.profit),
          total_sisihan: toInt(r.total_sisihan),
          laba_bersih: toInt(r.total_amount) - toInt(r.total_cost) - toInt(r.total_sisihan),
          has_saved_cost: Boolean(r.has_cost),
        })),
      },
    });
  }

  // MANUAL WITHDRAWAL (Pengambilan Manual)
  if (path === '/api/sisihan/withdrawals' && method === 'POST') {
    const body = await parseBody(request);
    const categoryId = Number(body.category_id);
    const category = await db.prepare(`SELECT * FROM sisihan_categories WHERE id = ?`).bind(categoryId).first();
    if (!category) return badRequest('Pos sisihan wajib dipilih');

    const amount = toInt(body.amount);
    if (amount <= 0) return badRequest('Nominal pengambilan harus lebih dari Rp 0');

    const withdrawnAt = String(body.withdrawn_at || nowIso()).trim();
    const notes = String(body.notes || '').trim();
    const deductMain = body.deduct_main_account ? 1 : 0;
    let account = null;
    if (deductMain) {
      const accountId = Number(body.account_id);
      account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
      if (!account) {
        return badRequest('Pilih rekening operasional (BCA / BPD Bali / Tunai) karena opsi potong saldo diaktifkan');
      }
    }

    // Cek pending saat ini untuk peringatan transparan (tetap boleh dicatat jika memang dikonfirmasi)
    const totals = await getSisihanCategoryTotals(db);
    const catTotal = totals.find((t) => t.id === categoryId);
    const currentPending = toInt(catTotal?.pending);
    if (amount > currentPending && !body.confirm_overdraft) {
      return json(
        {
          error: `Nominal pengambilan (${formatRp(amount)}) melebihi Pending pos ${category.name} (${formatRp(currentPending)}).`,
          needs_confirm: true,
          current_pending: currentPending,
          projected_pending: currentPending - amount,
        },
        409
      );
    }

    const ts = nowIso();
    const res = await db
      .prepare(
        `INSERT INTO sisihan_withdrawals
         (category_id, category_name, amount, withdrawn_at, notes,
          deduct_main_account, account_id, account_name, is_corrected, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        category.id,
        category.name,
        amount,
        withdrawnAt,
        notes,
        deductMain,
        account ? account.id : null,
        account ? account.name : '',
        ts,
        ts
      )
      .run();

    const withdrawalId = res.meta.last_row_id;

    // Catat ke Mutasi Sisihan
    await db
      .prepare(
        `INSERT INTO sisihan_mutations
         (mutated_at, category_id, category_name, direction, amount, category,
          ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
         VALUES (?, ?, ?, 'out', ?, 'pengambilan_manual', 'withdrawal', ?, '', ?, 0, '', ?)`
      )
      .bind(
        withdrawnAt,
        category.id,
        category.name,
        amount,
        withdrawalId,
        `Pengambilan manual pos ${category.name}${notes ? ' - ' + notes : ''}${deductMain ? ' (potong ' + account.name + ')' : ' (tidak potong rekening operasional)'}`,
        ts
      )
      .run();

    // HANYA potong rekening operasional jika user mengonfirmasi secara eksplisit
    if (deductMain && account) {
      await db
        .prepare(
          `INSERT INTO main_mutations
           (mutated_at, account_id, account_name, direction, amount, category,
            ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, 'out', ?, 'penarikan_sisihan', 'withdrawal', ?, '', ?, 0, '', ?)`
        )
        .bind(
          withdrawnAt,
          account.id,
          account.name,
          amount,
          withdrawalId,
          `Penarikan sisihan pos ${category.name}${notes ? ' - ' + notes : ''}`,
          ts
        )
        .run();
    }

    await writeAuditLog(db, {
      menu: 'sisihan',
      entity_type: 'sisihan_withdrawal',
      entity_id: withdrawalId,
      action: 'withdraw',
      new_value: {
        category: category.name,
        amount,
        withdrawn_at: withdrawnAt,
        deduct_main_account: Boolean(deductMain),
        account_name: account?.name || null,
        notes,
      },
      impact_summary:
        `Pengambilan manual pos ${category.name} sebesar ${formatRp(amount)}. ` +
        `Pending: ${formatRp(currentPending)} → ${formatRp(currentPending - amount)}. ` +
        (deductMain ? `Saldo ${account.name} ikut dipotong.` : 'Saldo rekening operasional tidak dipotong.'),
      reason: notes || `Pengambilan manual pos ${category.name}`,
    });

    const updatedTotals = await getSisihanCategoryTotals(db);
    return json({ data: { id: withdrawalId, categories: updatedTotals } }, 201);
  }

  // MANUAL RE-ALLOCATION PER INVOICE (with mandatory reason)
  const recalcMatch = path.match(/^\/api\/sisihan\/transactions\/(\d+)\/recalculate$/);
  if (recalcMatch && method === 'POST') {
    const txId = Number(recalcMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const reason = String(body.reason || '').trim();
    if (!reason) {
      return badRequest('Alasan perubahan wajib diisi saat menghitung ulang / mengedit alokasi sisihan');
    }

    const customAmounts = body.custom_amounts || null;
    const oldTotal = tx.total_sisihan;
    const res = await syncSisihanAllocations(db, {
      transactionId: txId,
      invoiceNo: tx.invoice_no,
      newProfit: tx.profit,
      reason,
      isAdjustment: true,
      customAmounts,
      mutatedAt: nowIso(),
    });

    await writeAuditLog(db, {
      menu: 'sisihan',
      entity_type: 'sisihan_allocation',
      entity_id: txId,
      invoice_no: tx.invoice_no,
      action: 'adjust',
      old_value: { total_sisihan: oldTotal },
      new_value: { total_sisihan: res.total_sisihan, changes: res.changes },
      impact_summary: `Alokasi sisihan ${tx.invoice_no} disesuaikan (${formatRp(oldTotal)} → ${formatRp(res.total_sisihan)}). Histori pengambilan manual tetap utuh.`,
      reason,
    });

    const updated = await getTransactionDetail(db, txId);
    return json({ data: updated });
  }

  return null;
}
