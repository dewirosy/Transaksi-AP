import {
  json,
  badRequest,
  notFound,
  toInt,
  nowIso,
  parseBody,
  writeAuditLog,
  formatRp,
  getAccountBalances,
  getSablonBalance,
  getSisihanCategoryTotals,
  computePaymentStatus,
  computePayoutStatus,
} from '../db.js';

export async function handleAuditAndDashboardRoutes(request, env, path, method, url) {
  const db = env.DB;

  // ---------- DASHBOARD SUMMARY ----------
  if (path === '/api/dashboard' && method === 'GET') {
    const [accounts, sablon, sisihanCats, txRowsRes, openFlagsRes, recentLogsRes] = await Promise.all([
      getAccountBalances(db),
      getSablonBalance(db),
      getSisihanCategoryTotals(db),
      db
        .prepare(
          `SELECT t.id, t.invoice_no, t.transaction_date, t.customer_name, t.company_name,
                  t.order_status, t.total_qty, t.total_amount,
                  IFNULL((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.id), 0) AS total_paid,
                  IFNULL((SELECT SUM(po.amount) FROM payouts po WHERE po.transaction_id = t.id), 0) AS total_payout,
                  IFNULL((SELECT SUM(ti.hpp_total) FROM transaction_items ti WHERE ti.transaction_id = t.id), 0) AS items_hpp,
                  tc.total_goods_cost, tc.sablon_cost, tc.total_cost, tc.profit,
                  IFNULL((SELECT SUM(sa.allocated_amount) FROM sisihan_allocations sa WHERE sa.transaction_id = t.id), 0) AS total_sisihan
           FROM transactions t
           LEFT JOIN transaction_costs tc ON tc.transaction_id = t.id
           ORDER BY t.transaction_date DESC, t.id DESC`
        )
        .all(),
      db.prepare(`SELECT * FROM reconciliation_flags WHERE status = 'open' ORDER BY created_at DESC`).all(),
      db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 6`).all(),
    ]);

    const txs = txRowsRes.results || [];
    let totalOmzet = 0;
    let totalBiaya = 0;
    let totalProfit = 0;
    let totalSisihan = 0;
    let totalPiutang = 0;
    let unpaidCount = 0;
    let pendingPayoutCount = 0;

    const recentTransactions = txs.slice(0, 6).map((t) => {
      const payStatus = computePaymentStatus(t.total_amount, t.total_paid);
      const goodsCost = t.total_goods_cost !== null ? toInt(t.total_goods_cost) : toInt(t.items_hpp);
      const payoutStatus = computePayoutStatus(goodsCost, t.total_payout);
      return {
        ...t,
        total_amount: toInt(t.total_amount),
        total_paid: toInt(t.total_paid),
        payment_status: payStatus,
        payout_status: payoutStatus,
      };
    });

    for (const t of txs) {
      totalOmzet += toInt(t.total_amount);
      if (t.total_cost !== null) totalBiaya += toInt(t.total_cost);
      if (t.profit !== null) totalProfit += toInt(t.profit);
      totalSisihan += toInt(t.total_sisihan);

      const diff = toInt(t.total_amount) - toInt(t.total_paid);
      if (diff > 0) {
        totalPiutang += diff;
        unpaidCount++;
      }

      const goodsCost = t.total_goods_cost !== null ? toInt(t.total_goods_cost) : toInt(t.items_hpp);
      if (computePayoutStatus(goodsCost, t.total_payout) === 'kurang') {
        pendingPayoutCount++;
      }
    }

    const totalCash = accounts.reduce((s, a) => s + toInt(a.balance), 0);
    const totalSisihanPending = sisihanCats.reduce((s, c) => s + toInt(c.pending), 0);
    const totalSisihanDiambil = sisihanCats.reduce((s, c) => s + toInt(c.sudah_diambil), 0);
    const labaBersih = totalOmzet - totalBiaya - totalSisihan;

    return json({
      data: {
        kpis: {
          total_transaksi_count: txs.length,
          total_omzet: totalOmzet,
          total_biaya: totalBiaya,
          total_profit: totalProfit,
          total_sisihan: totalSisihan,
          total_sisihan_diambil: totalSisihanDiambil,
          total_sisihan_pending: totalSisihanPending,
          laba_bersih: labaBersih,
          total_cash: totalCash,
          total_piutang: totalPiutang,
          unpaid_count: unpaidCount,
          pending_payout_count: pendingPayoutCount,
        },
        accounts,
        sablon,
        sisihan_categories: sisihanCats,
        recent_transactions: recentTransactions,
        open_flags: openFlagsRes.results || [],
        recent_logs: recentLogsRes.results || [],
      },
    });
  }

  // ---------- RECONCILIATION FLAGS ----------
  if (path === '/api/reconciliation' && method === 'GET') {
    const [flagsRes, sablon, sisihanCats, txRes] = await Promise.all([
      db.prepare(`SELECT * FROM reconciliation_flags ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC`).all(),
      getSablonBalance(db),
      getSisihanCategoryTotals(db),
      db
        .prepare(
          `SELECT t.id, t.invoice_no, t.customer_name, t.total_amount,
                  IFNULL((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.id), 0) AS total_paid,
                  IFNULL((SELECT SUM(po.amount) FROM payouts po WHERE po.transaction_id = t.id), 0) AS total_payout,
                  IFNULL(tc.total_goods_cost, 0) AS total_goods_cost
           FROM transactions t
           LEFT JOIN transaction_costs tc ON tc.transaction_id = t.id`
        )
        .all(),
    ]);

    const txs = txRes.results || [];
    const paymentDiscrepancies = txs
      .map((t) => ({
        id: t.id,
        invoice_no: t.invoice_no,
        customer_name: t.customer_name,
        total_amount: toInt(t.total_amount),
        total_paid: toInt(t.total_paid),
        diff: toInt(t.total_paid) - toInt(t.total_amount),
        status: computePaymentStatus(t.total_amount, t.total_paid),
      }))
      .filter((t) => t.status !== 'lunas');

    const payoutDiscrepancies = txs
      .map((t) => ({
        id: t.id,
        invoice_no: t.invoice_no,
        customer_name: t.customer_name,
        total_goods_cost: toInt(t.total_goods_cost),
        total_payout: toInt(t.total_payout),
        diff: toInt(t.total_payout) - toInt(t.total_goods_cost),
        status: computePayoutStatus(t.total_goods_cost, t.total_payout),
      }))
      .filter((t) => t.status === 'kurang' || t.status === 'lebih');

    const sisihanIssues = sisihanCats.filter((c) => c.needs_reconciliation || c.pending < 0);

    return json({
      data: {
        flags: flagsRes.results || [],
        sablon,
        sisihan_issues: sisihanIssues,
        payment_discrepancies: paymentDiscrepancies,
        payout_discrepancies: payoutDiscrepancies,
      },
    });
  }

  const resolveMatch = path.match(/^\/api\/reconciliation\/(\d+)\/resolve$/);
  if (resolveMatch && method === 'POST') {
    const id = Number(resolveMatch[1]);
    const flag = await db.prepare(`SELECT * FROM reconciliation_flags WHERE id = ?`).bind(id).first();
    if (!flag) return notFound('Flag rekonsiliasi tidak ditemukan');

    const body = await parseBody(request);
    const note = String(body.note || '').trim();
    if (!note) return badRequest('Catatan penyelesaian rekonsiliasi wajib diisi');

    if (flag.flag_type === 'sablon_negative_balance') {
      const sablon = await getSablonBalance(db);
      if (sablon.balance < 0) {
        return badRequest(
          `Saldo Mutasi Sablon masih minus (${formatRp(sablon.balance)}). Tambahkan alokasi atau kurangi belanja sebelum menyelesaikan rekonsiliasi ini.`
        );
      }
    }

    const ts = nowIso();
    await db
      .prepare(`UPDATE reconciliation_flags SET status = 'resolved', resolved_note = ?, resolved_at = ? WHERE id = ?`)
      .bind(note, ts, id)
      .run();

    if (flag.entity_type === 'sisihan_category' && flag.entity_id) {
      await db
        .prepare(`UPDATE sisihan_allocations SET needs_reconciliation = 0, reconciliation_note = '' WHERE category_id = ?`)
        .bind(flag.entity_id)
        .run();
    }

    await writeAuditLog(db, {
      menu: 'rekonsiliasi',
      entity_type: 'reconciliation_flag',
      entity_id: id,
      invoice_no: flag.invoice_no || '',
      action: 'reconcile',
      old_value: { status: 'open', message: flag.message },
      new_value: { status: 'resolved', resolved_note: note },
      impact_summary: `Isu rekonsiliasi ditandai selesai: ${flag.message}`,
      reason: note,
    });

    return json({ data: { id, status: 'resolved' } });
  }

  // ---------- AUDIT LOGS ----------
  if (path === '/api/audit-logs' && method === 'GET') {
    const menu = (url.searchParams.get('menu') || '').trim();
    const invoice = (url.searchParams.get('invoice') || '').trim();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const conditions = [];
    const params = [];
    if (menu && menu !== 'all') {
      conditions.push(`menu = ?`);
      params.push(menu);
    }
    if (invoice) {
      conditions.push(`invoice_no LIKE ?`);
      params.push(`%${invoice}%`);
    }

    let query = `SELECT * FROM audit_logs`;
    if (conditions.length > 0) query += ` WHERE ` + conditions.join(' AND ');
    query += ` ORDER BY created_at DESC, id DESC LIMIT 200`;

    const stmt = db.prepare(query);
    const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

    let rows = (results || []).map((r) => ({
      ...r,
      old_value: r.old_value ? safeParseJson(r.old_value) : null,
      new_value: r.new_value ? safeParseJson(r.new_value) : null,
    }));

    if (q) {
      rows = rows.filter(
        (r) =>
          (r.invoice_no || '').toLowerCase().includes(q) ||
          (r.reason || '').toLowerCase().includes(q) ||
          (r.impact_summary || '').toLowerCase().includes(q) ||
          (r.menu || '').toLowerCase().includes(q)
      );
    }

    return json({ data: rows });
  }

  return null;
}

function safeParseJson(str) {
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}
