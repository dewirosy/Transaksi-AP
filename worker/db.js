/**
 * Utilitas database, kalkulasi keuangan, mutasi koreksi, dan audit log
 * untuk Cloudflare D1 (SQLite).
 */

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

export function badRequest(message, details = null) {
  return json({ error: message, ...(details ? { details } : {}) }, 400);
}

export function notFound(message = 'Data tidak ditemukan') {
  return json({ error: message }, 404);
}

export function conflict(message, details = null) {
  return json({ error: message, ...(details ? { details } : {}) }, 409);
}

export function toInt(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(num);
}

export function toFloat(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return num;
}

export function nowIso() {
  return new Date().toISOString();
}

export function formatRp(amount) {
  const num = Math.round(Number(amount) || 0);
  const abs = Math.abs(num).toLocaleString('id-ID');
  return num < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function computePaymentStatus(totalAmount, totalPaid) {
  const total = toInt(totalAmount);
  const paid = toInt(totalPaid);
  if (total === 0 && paid === 0) return 'kurang';
  if (paid === total) return 'lunas';
  return paid < total ? 'kurang' : 'lebih';
}

export function computePayoutStatus(totalGoodsCost, totalPayout) {
  const target = toInt(totalGoodsCost);
  const paid = toInt(totalPayout);
  if (target === 0 && paid === 0) return 'belum ada biaya';
  if (paid === target) return 'lunas';
  return paid < target ? 'kurang' : 'lebih';
}

export async function parseBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export async function writeAuditLog(
  db,
  {
    menu,
    entity_type,
    entity_id = null,
    invoice_no = '',
    action,
    old_value = null,
    new_value = null,
    impact_summary = '',
    reason = '',
    actor = 'Admin',
    created_at = nowIso(),
  }
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (
        created_at, menu, entity_type, entity_id, invoice_no,
        action, old_value, new_value, impact_summary, reason, actor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      created_at,
      menu,
      entity_type,
      entity_id,
      invoice_no || '',
      action,
      old_value === null ? null : JSON.stringify(old_value),
      new_value === null ? null : JSON.stringify(new_value),
      impact_summary || '',
      reason || '',
      actor || 'Admin'
    )
    .run();
}

export async function createReconciliationFlag(
  db,
  { flag_type, entity_type, entity_id = null, invoice_no = '', severity = 'warning', message, amount_diff = 0 }
) {
  // Hindari duplikat flag terbuka dengan tipe & entitas sama
  const existing = await db
    .prepare(
      `SELECT id FROM reconciliation_flags
       WHERE flag_type = ? AND entity_type = ? AND IFNULL(entity_id, 0) = ? AND status = 'open'
       LIMIT 1`
    )
    .bind(flag_type, entity_type, entity_id ?? 0)
    .first();

  if (existing) {
    await db
      .prepare(
        `UPDATE reconciliation_flags
         SET message = ?, amount_diff = ?, severity = ?, invoice_no = ?, created_at = ?
         WHERE id = ?`
      )
      .bind(message, toInt(amount_diff), severity, invoice_no || '', nowIso(), existing.id)
      .run();
    return existing.id;
  }

  const res = await db
    .prepare(
      `INSERT INTO reconciliation_flags
       (flag_type, entity_type, entity_id, invoice_no, severity, message, amount_diff, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    )
    .bind(flag_type, entity_type, entity_id, invoice_no || '', severity, message, toInt(amount_diff), nowIso())
    .run();
  return res.meta?.last_row_id ?? null;
}

export async function getAccountBalances(db) {
  const { results } = await db
    .prepare(
      `SELECT
        a.id, a.code, a.name, a.account_number, a.holder_name,
        a.opening_balance, a.is_active, a.sort_order,
        IFNULL(SUM(CASE WHEN m.direction = 'in' THEN m.amount ELSE 0 END), 0) AS total_in,
        IFNULL(SUM(CASE WHEN m.direction = 'out' THEN m.amount ELSE 0 END), 0) AS total_out
       FROM accounts a
       LEFT JOIN main_mutations m ON m.account_id = a.id
       GROUP BY a.id
       ORDER BY a.sort_order ASC, a.id ASC`
    )
    .all();

  return (results || []).map((row) => {
    const opening = toInt(row.opening_balance);
    const totalIn = toInt(row.total_in);
    const totalOut = toInt(row.total_out);
    return {
      ...row,
      opening_balance: opening,
      total_in: totalIn,
      total_out: totalOut,
      balance: opening + totalIn - totalOut,
    };
  });
}

export async function getSablonBalance(db) {
  const row = await db
    .prepare(
      `SELECT
        IFNULL(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS total_in,
        IFNULL(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS total_out
       FROM sablon_mutations`
    )
    .first();
  const totalIn = toInt(row?.total_in);
  const totalOut = toInt(row?.total_out);
  return {
    total_in: totalIn,
    total_out: totalOut,
    balance: totalIn - totalOut,
  };
}

export async function getSisihanCategoryTotals(db) {
  const { results: categories } = await db
    .prepare(`SELECT * FROM sisihan_categories ORDER BY sort_order ASC, id ASC`)
    .all();

  const { results: allocs } = await db
    .prepare(
      `SELECT category_id,
              IFNULL(SUM(allocated_amount), 0) AS total_allocated,
              MAX(needs_reconciliation) AS needs_reconciliation
       FROM sisihan_allocations
       GROUP BY category_id`
    )
    .all();

  const { results: withdraws } = await db
    .prepare(
      `SELECT category_id, IFNULL(SUM(amount), 0) AS total_withdrawn
       FROM sisihan_withdrawals
       GROUP BY category_id`
    )
    .all();

  const allocMap = new Map((allocs || []).map((a) => [a.category_id, a]));
  const withdrawMap = new Map((withdraws || []).map((w) => [w.category_id, w]));

  return (categories || []).map((cat) => {
    const alloc = allocMap.get(cat.id);
    const withdraw = withdrawMap.get(cat.id);
    const totalIsian = toInt(alloc?.total_allocated);
    const sudahDiambil = toInt(withdraw?.total_withdrawn);
    const pending = totalIsian - sudahDiambil;
    const needsRecon = pending < 0 || Number(alloc?.needs_reconciliation || 0) === 1;
    return {
      ...cat,
      total_isian: totalIsian,
      sudah_diambil: sudahDiambil,
      pending,
      needs_reconciliation: needsRecon ? 1 : 0,
    };
  });
}

/**
 * Preview perubahan alokasi sisihan untuk 1 transaksi berdasarkan Profit baru.
 */
export async function previewSisihanForProfit(db, transactionId, newProfit) {
  const basisProfit = Math.max(0, toInt(newProfit));
  const { results: categories } = await db
    .prepare(`SELECT * FROM sisihan_categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
    .all();

  const { results: existingAllocs } = await db
    .prepare(`SELECT * FROM sisihan_allocations WHERE transaction_id = ?`)
    .bind(transactionId)
    .all();
  const existingMap = new Map((existingAllocs || []).map((a) => [a.category_id, a]));

  const totals = await getSisihanCategoryTotals(db);
  const totalMap = new Map(totals.map((t) => [t.id, t]));

  const items = [];
  const warnings = [];
  let oldTotal = 0;
  let newTotal = 0;

  for (const cat of categories || []) {
    const existing = existingMap.get(cat.id);
    const oldAmt = toInt(existing?.allocated_amount);
    const pct = toFloat(existing?.percentage ?? cat.percentage, cat.percentage);
    const newAmt = Math.round((basisProfit * pct) / 100);
    const delta = newAmt - oldAmt;
    oldTotal += oldAmt;
    newTotal += newAmt;

    const catTotal = totalMap.get(cat.id);
    const projectedCatPending = toInt(catTotal?.pending) + delta;

    if (delta < 0 && projectedCatPending < 0) {
      warnings.push(
        `Pos Sisihan "${cat.name}" sudah diambil ${formatRp(catTotal?.sudah_diambil)}, sehingga Pending menjadi ${formatRp(projectedCatPending)} (perlu rekonsiliasi).`
      );
    }

    items.push({
      category_id: cat.id,
      category_name: cat.name,
      percentage: pct,
      old_amount: oldAmt,
      new_amount: newAmt,
      delta,
      projected_pending: projectedCatPending,
    });
  }

  return {
    basis_profit: basisProfit,
    old_total: oldTotal,
    new_total: newTotal,
    delta_total: newTotal - oldTotal,
    items,
    warnings,
  };
}

/**
 * Terapkan pembaruan alokasi sisihan untuk 1 transaksi.
 * Tidak menghapus histori pengambilan manual; perubahan dicatat sebagai baris penyesuaian di sisihan_mutations.
 */
export async function syncSisihanAllocations(
  db,
  { transactionId, invoiceNo, newProfit, reason = '', isAdjustment = false, customAmounts = null, mutatedAt = nowIso() }
) {
  const basisProfit = Math.max(0, toInt(newProfit));
  const { results: categories } = await db
    .prepare(`SELECT * FROM sisihan_categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
    .all();

  const { results: existingAllocs } = await db
    .prepare(`SELECT * FROM sisihan_allocations WHERE transaction_id = ?`)
    .bind(transactionId)
    .all();
  const existingMap = new Map((existingAllocs || []).map((a) => [a.category_id, a]));

  let totalSisihan = 0;
  const changes = [];

  for (const cat of categories || []) {
    const existing = existingMap.get(cat.id);
    const pct =
      customAmounts && customAmounts[cat.id]?.percentage !== undefined
        ? toFloat(customAmounts[cat.id].percentage, cat.percentage)
        : toFloat(existing?.percentage ?? cat.percentage, cat.percentage);

    const oldAmt = toInt(existing?.allocated_amount);
    const newAmt =
      customAmounts && customAmounts[cat.id]?.allocated_amount !== undefined
        ? Math.max(0, toInt(customAmounts[cat.id].allocated_amount))
        : Math.round((basisProfit * pct) / 100);

    const delta = newAmt - oldAmt;
    totalSisihan += newAmt;

    // Cek apakah pos pernah memiliki pengambilan manual
    const wRow = await db
      .prepare(`SELECT IFNULL(SUM(amount), 0) AS total_withdrawn FROM sisihan_withdrawals WHERE category_id = ?`)
      .bind(cat.id)
      .first();
    const totalWithdrawn = toInt(wRow?.total_withdrawn);

    // Hitung total alokasi pos lain
    const otherRow = await db
      .prepare(
        `SELECT IFNULL(SUM(allocated_amount), 0) AS other_total
         FROM sisihan_allocations
         WHERE category_id = ? AND transaction_id != ?`
      )
      .bind(cat.id, transactionId)
      .first();
    const projectedTotalPos = toInt(otherRow?.other_total) + newAmt;
    const projectedPending = projectedTotalPos - totalWithdrawn;
    const needsRecon = projectedPending < 0 ? 1 : 0;
    const reconNote = needsRecon
      ? `Selisih ${formatRp(projectedPending)} karena pengambilan manual melebihi total isian terbaru`
      : '';

    if (existing) {
      await db
        .prepare(
          `UPDATE sisihan_allocations
           SET category_name = ?, percentage = ?, basis_profit = ?, allocated_amount = ?,
               needs_reconciliation = ?, reconciliation_note = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(cat.name, pct, basisProfit, newAmt, needsRecon, reconNote, mutatedAt, existing.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO sisihan_allocations
           (transaction_id, category_id, category_name, percentage, basis_profit, allocated_amount,
            needs_reconciliation, reconciliation_note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(transactionId, cat.id, cat.name, pct, basisProfit, newAmt, needsRecon, reconNote, mutatedAt, mutatedAt)
        .run();
    }

    if (delta !== 0) {
      const direction = delta > 0 ? 'in' : 'out';
      const absDelta = Math.abs(delta);
      const isAdjRow = isAdjustment || Boolean(existing);
      const description = isAdjRow
        ? `Koreksi alokasi ${cat.name} ${invoiceNo} (${formatRp(oldAmt)} → ${formatRp(newAmt)})`
        : `Alokasi ${pct}% dari profit ${invoiceNo}`;

      await db
        .prepare(
          `INSERT INTO sisihan_mutations
           (mutated_at, category_id, category_name, direction, amount, category,
            ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'transaction', ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          mutatedAt,
          cat.id,
          cat.name,
          direction,
          absDelta,
          isAdjRow ? 'koreksi_sisihan' : 'alokasi_sisihan',
          transactionId,
          invoiceNo,
          description,
          isAdjRow ? 1 : 0,
          isAdjRow ? reason : '',
          mutatedAt
        )
        .run();

      changes.push({
        category_id: cat.id,
        category_name: cat.name,
        old_amount: oldAmt,
        new_amount: newAmt,
        delta,
      });
    }

    if (needsRecon) {
      await createReconciliationFlag(db, {
        flag_type: 'sisihan_negative_pending',
        entity_type: 'sisihan_category',
        entity_id: cat.id,
        invoice_no: invoiceNo,
        severity: 'warning',
        message: `Pos Sisihan "${cat.name}" menjadi minus (${formatRp(projectedPending)}) setelah perubahan ${invoiceNo}. Histori pengambilan manual tetap disimpan.`,
        amount_diff: projectedPending,
      });
    }
  }

  return { total_sisihan: totalSisihan, changes };
}

/**
 * Ambil detail lengkap satu transaksi beserta item, pembayaran, biaya, payout, dan sisihan.
 */
export async function getTransactionDetail(db, id) {
  const tx = await db.prepare(`SELECT * FROM transactions WHERE id = ?`).bind(id).first();
  if (!tx) return null;

  const [itemsRes, paymentsRes, costRow, payoutsRes, sisihanRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM transaction_items WHERE transaction_id = ? ORDER BY sort_order ASC, id ASC`)
      .bind(id)
      .all(),
    db.prepare(`SELECT * FROM payments WHERE transaction_id = ? ORDER BY slot ASC`).bind(id).all(),
    db.prepare(`SELECT * FROM transaction_costs WHERE transaction_id = ?`).bind(id).first(),
    db.prepare(`SELECT * FROM payouts WHERE transaction_id = ? ORDER BY slot ASC`).bind(id).all(),
    db
      .prepare(
        `SELECT sa.*, sc.sort_order
         FROM sisihan_allocations sa
         LEFT JOIN sisihan_categories sc ON sc.id = sa.category_id
         WHERE sa.transaction_id = ?
         ORDER BY sc.sort_order ASC, sa.id ASC`
      )
      .bind(id)
      .all(),
  ]);

  const items = itemsRes.results || [];
  const payments = paymentsRes.results || [];
  const payouts = payoutsRes.results || [];
  const sisihan = sisihanRes.results || [];

  const totalPaid = payments.reduce((sum, p) => sum + toInt(p.amount), 0);
  const paymentDiff = totalPaid - toInt(tx.total_amount);
  const paymentStatus = computePaymentStatus(tx.total_amount, totalPaid);

  const totalGoodsCost = costRow
    ? toInt(costRow.total_goods_cost)
    : items.reduce((sum, i) => sum + toInt(i.hpp_total), 0);
  const sablonCost = toInt(costRow?.sablon_cost);
  const shippingCost = toInt(costRow?.shipping_cost);
  const fixedCost = toInt(costRow?.fixed_cost);
  const otherCost = toInt(costRow?.other_cost);
  const totalCost = totalGoodsCost + sablonCost + shippingCost + fixedCost + otherCost;
  const profit = toInt(tx.total_amount) - totalCost;

  const totalPayout = payouts.reduce((sum, p) => sum + toInt(p.amount), 0);
  const payoutDiff = totalPayout - totalGoodsCost;
  const payoutStatus = computePayoutStatus(totalGoodsCost, totalPayout);

  const totalSisihan = sisihan.reduce((sum, s) => sum + toInt(s.allocated_amount), 0);
  const netProfit = profit - totalSisihan;

  return {
    ...tx,
    total_qty: toInt(tx.total_qty),
    total_amount: toInt(tx.total_amount),
    total_paid: totalPaid,
    payment_diff: paymentDiff,
    payment_status: paymentStatus,
    total_goods_cost: totalGoodsCost,
    sablon_cost: sablonCost,
    shipping_cost: shippingCost,
    fixed_cost: fixedCost,
    other_cost: otherCost,
    total_cost: totalCost,
    profit,
    total_payout: totalPayout,
    payout_diff: payoutDiff,
    payout_status: payoutStatus,
    total_sisihan: totalSisihan,
    net_profit: netProfit,
    has_saved_cost: Boolean(costRow),
    cost: costRow || null,
    items,
    payments,
    payouts,
    sisihan_allocations: sisihan,
  };
}
