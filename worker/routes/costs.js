import {
  json,
  badRequest,
  notFound,
  toInt,
  nowIso,
  formatRp,
  parseBody,
  writeAuditLog,
  createReconciliationFlag,
  getSablonBalance,
  getAccountBalances,
  previewSisihanForProfit,
  syncSisihanAllocations,
  computePayoutStatus,
  getTransactionDetail,
} from '../db.js';

function computeCostProjection(tx, body) {
  const itemHppMap = new Map();
  if (Array.isArray(body.items)) {
    for (const row of body.items) {
      itemHppMap.set(Number(row.id), Math.max(0, toInt(row.hpp_unit)));
    }
  }

  let newGoodsCost = 0;
  const updatedItems = tx.items.map((item) => {
    const hppUnit = itemHppMap.has(item.id) ? itemHppMap.get(item.id) : toInt(item.hpp_unit);
    const hppTotal = toInt(item.qty) * hppUnit;
    newGoodsCost += hppTotal;
    return {
      ...item,
      new_hpp_unit: hppUnit,
      new_hpp_total: hppTotal,
    };
  });

  const sablonCost = Math.max(0, toInt(body.sablon_cost ?? tx.sablon_cost));
  const shippingCost = Math.max(0, toInt(body.shipping_cost ?? tx.shipping_cost));
  const fixedCost = Math.max(0, toInt(body.fixed_cost ?? tx.fixed_cost));
  const otherCost = Math.max(0, toInt(body.other_cost ?? tx.other_cost));
  const nonSablonTotal = shippingCost + fixedCost + otherCost;
  const totalCost = newGoodsCost + sablonCost + nonSablonTotal;
  const profit = toInt(tx.total_amount) - totalCost;

  return {
    updatedItems,
    newGoodsCost,
    sablonCost,
    shippingCost,
    fixedCost,
    otherCost,
    nonSablonTotal,
    totalCost,
    profit,
  };
}

export async function handleCostRoutes(request, env, path, method) {
  const db = env.DB;

  // PREVIEW COST SAVE / EDIT
  const previewMatch = path.match(/^\/api\/transactions\/(\d+)\/costs\/preview$/);
  if (previewMatch && method === 'POST') {
    const txId = Number(previewMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const proj = computeCostProjection(tx, body);
    const sablonBal = await getSablonBalance(db);
    const oldSablon = toInt(tx.cost?.sablon_cost);
    const deltaSablon = proj.sablonCost - oldSablon;
    const projectedSablonBalance = sablonBal.balance + deltaSablon;

    const oldNonSablon = tx.cost
      ? toInt(tx.cost.shipping_cost) + toInt(tx.cost.fixed_cost) + toInt(tx.cost.other_cost)
      : 0;
    const newAccountId =
      body.non_sablon_account_id !== undefined
        ? body.non_sablon_account_id
          ? Number(body.non_sablon_account_id)
          : null
        : tx.cost?.non_sablon_account_id || null;
    const trackInMain =
      body.track_non_sablon_in_main !== undefined
        ? body.track_non_sablon_in_main
          ? 1
          : 0
        : tx.cost?.track_non_sablon_in_main ?? 1;

    const sisihanPreview = await previewSisihanForProfit(db, txId, proj.profit);
    const warnings = [...sisihanPreview.warnings];

    if (projectedSablonBalance < 0) {
      warnings.unshift(
        `PERINGATAN SALDO MINUS: Perubahan Biaya Sablon membuat saldo Mutasi Sablon menjadi ${formatRp(projectedSablonBalance)} (saat ini ${formatRp(sablonBal.balance)}, delta ${deltaSablon >= 0 ? '+' : ''}${formatRp(deltaSablon)}).`
      );
    }

    if (proj.profit < 0) {
      warnings.push(
        `Profit menjadi minus (${formatRp(proj.profit)}). Total Biaya melebihi nilai transaksi; alokasi sisihan otomatis diset Rp 0.`
      );
    }

    if (proj.newGoodsCost !== tx.total_goods_cost && tx.total_payout > 0) {
      const oldStatus = tx.payout_status;
      const newStatus = computePayoutStatus(proj.newGoodsCost, tx.total_payout);
      if (oldStatus !== newStatus) {
        warnings.push(
          `Status Payout vendor berubah dari "${oldStatus}" → "${newStatus}" karena Total Biaya Barang berubah.`
        );
      }
    }

    const oldMainTracked = tx.cost?.track_non_sablon_in_main ? oldNonSablon : 0;
    const newMainTracked = trackInMain && newAccountId ? proj.nonSablonTotal : 0;
    const mutasiEffects = [];
    if (deltaSablon !== 0) {
      mutasiEffects.push(
        `Mutasi Sablon: ${tx.cost ? 'baris koreksi' : 'alokasi baru'} ${deltaSablon > 0 ? 'MASUK' : 'KELUAR'} ${formatRp(Math.abs(deltaSablon))} (saldo proyeksi: ${formatRp(projectedSablonBalance)})`
      );
    }
    if (newMainTracked !== oldMainTracked || (tx.cost?.non_sablon_account_id !== newAccountId && (oldMainTracked > 0 || newMainTracked > 0))) {
      mutasiEffects.push(
        `Mutasi Utama (biaya non-sablon): ${formatRp(oldMainTracked)} → ${formatRp(newMainTracked)}`
      );
    }

    return json({
      data: {
        invoice_no: tx.invoice_no,
        is_edit: Boolean(tx.cost),
        old_goods_cost: tx.total_goods_cost,
        new_goods_cost: proj.newGoodsCost,
        old_sablon_cost: oldSablon,
        new_sablon_cost: proj.sablonCost,
        delta_sablon: deltaSablon,
        current_sablon_balance: sablonBal.balance,
        projected_sablon_balance: projectedSablonBalance,
        sablon_will_be_negative: projectedSablonBalance < 0,
        old_total_cost: tx.total_cost,
        new_total_cost: proj.totalCost,
        old_profit: tx.profit,
        new_profit: proj.profit,
        old_net_profit: tx.net_profit,
        new_net_profit: proj.profit - sisihanPreview.new_total,
        sisihan_preview: sisihanPreview,
        mutasi_effects: mutasiEffects,
        warnings,
      },
    });
  }

  // SAVE / EDIT COSTS
  const saveMatch = path.match(/^\/api\/transactions\/(\d+)\/costs$/);
  if (saveMatch && method === 'POST') {
    const txId = Number(saveMatch[1]);
    const tx = await getTransactionDetail(db, txId);
    if (!tx) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const oldCost = tx.cost;
    const reason = String(body.reason || '').trim();
    if (oldCost && !reason) {
      return badRequest('Alasan perubahan wajib diisi saat mengedit biaya yang sudah tersimpan');
    }

    const proj = computeCostProjection(tx, body);
    const notes = String(body.notes ?? oldCost?.notes ?? '').trim();
    const trackInMain =
      body.track_non_sablon_in_main !== undefined
        ? body.track_non_sablon_in_main
          ? 1
          : 0
        : oldCost?.track_non_sablon_in_main ?? 1;

    let nonSablonAccountId =
      body.non_sablon_account_id !== undefined
        ? body.non_sablon_account_id
          ? Number(body.non_sablon_account_id)
          : null
        : oldCost?.non_sablon_account_id || null;

    let nonSablonAccount = null;
    if (trackInMain && nonSablonAccountId) {
      nonSablonAccount = await db
        .prepare(`SELECT * FROM accounts WHERE id = ?`)
        .bind(nonSablonAccountId)
        .first();
      if (!nonSablonAccount) nonSablonAccountId = null;
    }

    const ts = nowIso();

    // Update HPP per item
    for (const item of proj.updatedItems) {
      await db
        .prepare(`UPDATE transaction_items SET hpp_unit = ?, hpp_total = ? WHERE id = ?`)
        .bind(item.new_hpp_unit, item.new_hpp_total, item.id)
        .run();
    }

    if (oldCost) {
      await db
        .prepare(
          `UPDATE transaction_costs
           SET total_goods_cost = ?, sablon_cost = ?, shipping_cost = ?, fixed_cost = ?, other_cost = ?,
               non_sablon_account_id = ?, track_non_sablon_in_main = ?,
               total_cost = ?, profit = ?, notes = ?, updated_at = ?
           WHERE transaction_id = ?`
        )
        .bind(
          proj.newGoodsCost,
          proj.sablonCost,
          proj.shippingCost,
          proj.fixedCost,
          proj.otherCost,
          nonSablonAccountId,
          trackInMain,
          proj.totalCost,
          proj.profit,
          notes,
          ts,
          txId
        )
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO transaction_costs
           (transaction_id, total_goods_cost, sablon_cost, shipping_cost, fixed_cost, other_cost,
            non_sablon_account_id, track_non_sablon_in_main, total_cost, profit, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          txId,
          proj.newGoodsCost,
          proj.sablonCost,
          proj.shippingCost,
          proj.fixedCost,
          proj.otherCost,
          nonSablonAccountId,
          trackInMain,
          proj.totalCost,
          proj.profit,
          notes,
          ts,
          ts
        )
        .run();
    }

    // ---------- MUTASI SABLON (dipisah dari Mutasi Utama) ----------
    const oldSablon = toInt(oldCost?.sablon_cost);
    const deltaSablon = proj.sablonCost - oldSablon;
    if (deltaSablon !== 0) {
      const isAdj = Boolean(oldCost);
      await db
        .prepare(
          `INSERT INTO sablon_mutations
           (mutated_at, direction, amount, category, ref_type, ref_id, invoice_no,
            description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, ?, 'cost', ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          ts,
          deltaSablon > 0 ? 'in' : 'out',
          Math.abs(deltaSablon),
          isAdj ? 'koreksi_biaya_sablon' : 'alokasi_biaya_sablon',
          txId,
          tx.invoice_no,
          isAdj
            ? `Koreksi Biaya Sablon ${tx.invoice_no} (${formatRp(oldSablon)} → ${formatRp(proj.sablonCost)})`
            : `Alokasi Biaya Sablon ${tx.invoice_no} (${tx.company_name || tx.customer_name})`,
          isAdj ? 1 : 0,
          isAdj ? reason : '',
          ts
        )
        .run();
    }

    // Cek saldo Mutasi Sablon setelah update
    const afterSablonBal = await getSablonBalance(db);
    if (afterSablonBal.balance < 0) {
      await createReconciliationFlag(db, {
        flag_type: 'sablon_negative_balance',
        entity_type: 'sablon_mutation',
        entity_id: txId,
        invoice_no: tx.invoice_no,
        severity: 'danger',
        message: `Saldo Mutasi Sablon minus (${formatRp(afterSablonBal.balance)}) setelah perubahan Biaya Sablon pada ${tx.invoice_no}.`,
        amount_diff: afterSablonBal.balance,
      });
    } else {
      // Tutup flag minus sablon yang sudah kembali >= 0
      await db
        .prepare(
          `UPDATE reconciliation_flags
           SET status = 'resolved', resolved_note = 'Saldo Mutasi Sablon kembali positif/nol', resolved_at = ?
           WHERE flag_type = 'sablon_negative_balance' AND status = 'open'`
        )
        .bind(ts)
        .run();
    }

    // ---------- MUTASI UTAMA (Biaya Non-Sablon: Ongkir, Tetap, Lainnya) ----------
    const oldNonSablonTotal = oldCost
      ? toInt(oldCost.shipping_cost) + toInt(oldCost.fixed_cost) + toInt(oldCost.other_cost)
      : 0;
    const oldTracked = oldCost?.track_non_sablon_in_main && oldCost?.non_sablon_account_id ? oldNonSablonTotal : 0;
    const newTracked = trackInMain && nonSablonAccount ? proj.nonSablonTotal : 0;
    const oldAccId = oldCost?.non_sablon_account_id || null;

    if (oldTracked > 0 || newTracked > 0) {
      const balances = await getAccountBalances(db);
      const oldAcc = balances.find((a) => a.id === oldAccId);

      if (oldTracked > 0 && oldAccId && oldAccId !== nonSablonAccountId) {
        // Reversal pada rekening lama + baris baru pada rekening baru
        await db
          .prepare(
            `INSERT INTO main_mutations
             (mutated_at, account_id, account_name, direction, amount, category,
              ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
             VALUES (?, ?, ?, 'in', ?, 'koreksi_biaya', 'cost', ?, ?, ?, 1, ?, ?)`
          )
          .bind(
            ts,
            oldAccId,
            oldAcc?.name || 'Rekening Lama',
            oldTracked,
            txId,
            tx.invoice_no,
            `Koreksi balik biaya non-sablon ${tx.invoice_no} (pindah/nonaktif rekening)`,
            reason,
            ts
          )
          .run();

        if (newTracked > 0 && nonSablonAccount) {
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, 'out', ?, 'koreksi_biaya', 'cost', ?, ?, ?, 1, ?, ?)`
            )
            .bind(
              ts,
              nonSablonAccount.id,
              nonSablonAccount.name,
              newTracked,
              txId,
              tx.invoice_no,
              `Biaya non-sablon ${tx.invoice_no} (Ongkir ${formatRp(proj.shippingCost)} + Tetap ${formatRp(proj.fixedCost)} + Lainnya ${formatRp(proj.otherCost)})`,
              reason,
              ts
            )
            .run();
        }
      } else {
        const deltaNonSablon = newTracked - oldTracked;
        if (deltaNonSablon !== 0 && nonSablonAccount) {
          const isAdj = Boolean(oldCost) && oldTracked > 0;
          await db
            .prepare(
              `INSERT INTO main_mutations
               (mutated_at, account_id, account_name, direction, amount, category,
                ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'cost', ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              ts,
              nonSablonAccount.id,
              nonSablonAccount.name,
              deltaNonSablon > 0 ? 'out' : 'in',
              Math.abs(deltaNonSablon),
              isAdj ? 'koreksi_biaya' : 'biaya_operasional',
              txId,
              tx.invoice_no,
              isAdj
                ? `Koreksi biaya non-sablon ${tx.invoice_no} (${formatRp(oldTracked)} → ${formatRp(newTracked)})`
                : `Biaya non-sablon ${tx.invoice_no} (Ongkir ${formatRp(proj.shippingCost)} + Tetap ${formatRp(proj.fixedCost)} + Lainnya ${formatRp(proj.otherCost)})`,
              isAdj ? 1 : 0,
              isAdj ? reason : '',
              ts
            )
            .run();
        }
      }
    }

    // ---------- SYNC 7 POS SISIHAN ----------
    const sisRes = await syncSisihanAllocations(db, {
      transactionId: txId,
      invoiceNo: tx.invoice_no,
      newProfit: proj.profit,
      reason: reason || 'Kalkulasi awal alokasi sisihan dari profit',
      isAdjustment: Boolean(oldCost),
      mutatedAt: ts,
    });

    const updated = await getTransactionDetail(db, txId);

    await writeAuditLog(db, {
      menu: 'biaya',
      entity_type: 'transaction_cost',
      entity_id: txId,
      invoice_no: tx.invoice_no,
      action: oldCost ? 'adjust' : 'create',
      old_value: oldCost
        ? {
            total_goods_cost: oldCost.total_goods_cost,
            sablon_cost: oldCost.sablon_cost,
            shipping_cost: oldCost.shipping_cost,
            fixed_cost: oldCost.fixed_cost,
            other_cost: oldCost.other_cost,
            total_cost: oldCost.total_cost,
            profit: oldCost.profit,
          }
        : null,
      new_value: {
        total_goods_cost: proj.newGoodsCost,
        sablon_cost: proj.sablonCost,
        shipping_cost: proj.shippingCost,
        fixed_cost: proj.fixedCost,
        other_cost: proj.otherCost,
        total_cost: proj.totalCost,
        profit: proj.profit,
        total_sisihan: sisRes.total_sisihan,
        sablon_balance_after: afterSablonBal.balance,
      },
      impact_summary:
        `Total Biaya ${formatRp(tx.total_cost)} → ${formatRp(proj.totalCost)}; ` +
        `Sablon ${formatRp(oldSablon)} → ${formatRp(proj.sablonCost)} (saldo Sablon: ${formatRp(afterSablonBal.balance)}); ` +
        `Profit ${formatRp(tx.profit)} → ${formatRp(proj.profit)}; ` +
        `Sisihan ${formatRp(sisRes.total_sisihan)}`,
      reason: reason || 'Pencatatan biaya transaksi & alokasi sisihan',
    });

    return json({
      data: updated,
      sablon_balance: afterSablonBal.balance,
      warning_sablon_minus: afterSablonBal.balance < 0,
    }, oldCost ? 200 : 201);
  }

  return null;
}
