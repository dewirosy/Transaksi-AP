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
  getAccountBalances,
  getSablonBalance,
  getSisihanCategoryTotals,
} from '../db.js';

export async function handleMutationRoutes(request, env, path, method, url) {
  const db = env.DB;

  // ---------- 1. MUTASI UTAMA (Filter BCA / BPD Bali / Tunai) ----------
  if (path === '/api/mutations/main' && method === 'GET') {
    const accountIdParam = url.searchParams.get('account_id');
    const accountId = accountIdParam && accountIdParam !== 'all' ? Number(accountIdParam) : null;
    const onlyAdjust = url.searchParams.get('only_adjustments') === '1';

    const accounts = await getAccountBalances(db);
    let query = `SELECT * FROM main_mutations`;
    const conditions = [];
    const params = [];

    if (accountId) {
      conditions.push(`account_id = ?`);
      params.push(accountId);
    }
    if (onlyAdjust) {
      conditions.push(`is_adjustment = 1`);
    }
    if (conditions.length > 0) query += ` WHERE ` + conditions.join(' AND ');
    query += ` ORDER BY mutated_at ASC, id ASC`;

    const stmt = db.prepare(query);
    const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

    // Hitung saldo berjalan per rekening (jika filter 1 rekening atau semua)
    const runningMap = new Map(accounts.map((a) => [a.id, toInt(a.opening_balance)]));
    let totalRunning = accountId
      ? toInt(accounts.find((a) => a.id === accountId)?.opening_balance)
      : accounts.reduce((s, a) => s + toInt(a.opening_balance), 0);

    const rowsWithBalance = (results || []).map((row) => {
      const signed = row.direction === 'in' ? toInt(row.amount) : -toInt(row.amount);
      const nextAccBal = (runningMap.get(row.account_id) ?? 0) + signed;
      runningMap.set(row.account_id, nextAccBal);
      totalRunning += signed;
      return {
        ...row,
        amount: toInt(row.amount),
        account_running_balance: nextAccBal,
        running_balance: accountId ? nextAccBal : totalRunning,
      };
    });

    // Tampilkan terbaru di atas
    rowsWithBalance.reverse();

    const filteredOpening = accountId
      ? toInt(accounts.find((a) => a.id === accountId)?.opening_balance)
      : accounts.reduce((s, a) => s + toInt(a.opening_balance), 0);
    const filteredBalance = accountId
      ? toInt(accounts.find((a) => a.id === accountId)?.balance)
      : accounts.reduce((s, a) => s + toInt(a.balance), 0);

    return json({
      data: {
        accounts,
        opening_balance: filteredOpening,
        current_balance: filteredBalance,
        rows: rowsWithBalance,
      },
    });
  }

  // MANUAL ADJUSTMENT / ENTRY IN MUTASI UTAMA
  if (path === '/api/mutations/main/adjustment' && method === 'POST') {
    const body = await parseBody(request);
    const accountId = Number(body.account_id);
    const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).first();
    if (!account) return badRequest('Rekening wajib dipilih');

    const direction = body.direction === 'out' ? 'out' : 'in';
    const amount = toInt(body.amount);
    if (amount <= 0) return badRequest('Nominal harus lebih dari Rp 0');

    const description = String(body.description || '').trim();
    const reason = String(body.reason || '').trim();
    if (!description || !reason) {
      return badRequest('Keterangan dan alasan penyesuaian/koreksi wajib diisi');
    }

    const isAdjustment = body.is_adjustment !== false ? 1 : 0;
    const category = isAdjustment
      ? 'penyesuaian_manual'
      : direction === 'in'
        ? 'kas_masuk_manual'
        : 'kas_keluar_manual';
    const mutatedAt = String(body.mutated_at || nowIso()).trim();
    const invoiceNo = String(body.invoice_no || '').trim();
    const ts = nowIso();

    const res = await db
      .prepare(
        `INSERT INTO main_mutations
         (mutated_at, account_id, account_name, direction, amount, category,
          ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'manual', NULL, ?, ?, ?, ?, ?)`
      )
      .bind(mutatedAt, account.id, account.name, direction, amount, category, invoiceNo, description, isAdjustment, reason, ts)
      .run();

    await writeAuditLog(db, {
      menu: 'mutasi_utama',
      entity_type: 'main_mutation',
      entity_id: res.meta.last_row_id,
      invoice_no: invoiceNo,
      action: isAdjustment ? 'adjust' : 'create',
      new_value: { account_name: account.name, direction, amount, description },
      impact_summary: `${isAdjustment ? 'Koreksi' : 'Transaksi manual'} ${direction === 'in' ? 'MASUK' : 'KELUAR'} ${formatRp(amount)} pada ${account.name}`,
      reason,
    });

    return json({ data: { id: res.meta.last_row_id } }, 201);
  }

  // ---------- 2. MUTASI SISIHAN ----------
  if (path === '/api/mutations/sisihan' && method === 'GET') {
    const catParam = url.searchParams.get('category_id');
    const categoryId = catParam && catParam !== 'all' ? Number(catParam) : null;

    const categories = await getSisihanCategoryTotals(db);
    let query = `SELECT * FROM sisihan_mutations`;
    const params = [];
    if (categoryId) {
      query += ` WHERE category_id = ?`;
      params.push(categoryId);
    }
    query += ` ORDER BY mutated_at DESC, id DESC`;

    const stmt = db.prepare(query);
    const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

    return json({
      data: {
        categories,
        rows: (results || []).map((r) => ({ ...r, amount: toInt(r.amount) })),
      },
    });
  }

  // ---------- 3. MUTASI SABLON ----------
  if (path === '/api/mutations/sablon' && method === 'GET') {
    const [bal, rowsRes, expRes] = await Promise.all([
      getSablonBalance(db),
      db.prepare(`SELECT * FROM sablon_mutations ORDER BY mutated_at ASC, id ASC`).all(),
      db.prepare(`SELECT * FROM sablon_expenses ORDER BY spent_at DESC, id DESC`).all(),
    ]);

    let running = 0;
    const rowsWithBalance = (rowsRes.results || []).map((r) => {
      const signed = r.direction === 'in' ? toInt(r.amount) : -toInt(r.amount);
      running += signed;
      return {
        ...r,
        amount: toInt(r.amount),
        running_balance: running,
      };
    });
    rowsWithBalance.reverse();

    return json({
      data: {
        ...bal,
        is_minus: bal.balance < 0,
        rows: rowsWithBalance,
        expenses: (expRes.results || []).map((e) => ({ ...e, amount: toInt(e.amount) })),
      },
    });
  }

  // CREATE BELANJA WORKSHOP SABLON
  if (path === '/api/mutations/sablon/expenses' && method === 'POST') {
    const body = await parseBody(request);
    const title = String(body.title || '').trim();
    const amount = toInt(body.amount);
    if (!title) return badRequest('Nama belanja workshop wajib diisi');
    if (amount <= 0) return badRequest('Nominal belanja harus lebih dari Rp 0');

    const category = String(body.category || 'Bahan Sablon').trim();
    const spentAt = String(body.spent_at || nowIso()).trim();
    const notes = String(body.notes || '').trim();
    const deductMain = body.deduct_main_account ? 1 : 0;
    let account = null;
    if (deductMain) {
      account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(Number(body.account_id)).first();
      if (!account) return badRequest('Pilih rekening sumber karena opsi potong saldo operasional diaktifkan');
    }

    const currentBal = await getSablonBalance(db);
    const projectedBal = currentBal.balance - amount;
    if (projectedBal < 0 && !body.confirm_minus) {
      return json(
        {
          error: `PERINGATAN SALDO MINUS: Belanja ${formatRp(amount)} membuat saldo Mutasi Sablon menjadi ${formatRp(projectedBal)}.`,
          needs_confirm: true,
          current_balance: currentBal.balance,
          projected_balance: projectedBal,
        },
        409
      );
    }

    const ts = nowIso();
    const expRes = await db
      .prepare(
        `INSERT INTO sablon_expenses
         (title, category, amount, spent_at, deduct_main_account, account_id, account_name, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        title,
        category,
        amount,
        spentAt,
        deductMain,
        account ? account.id : null,
        account ? account.name : '',
        notes,
        ts,
        ts
      )
      .run();

    const expId = expRes.meta.last_row_id;

    await db
      .prepare(
        `INSERT INTO sablon_mutations
         (mutated_at, direction, amount, category, ref_type, ref_id, invoice_no,
          description, is_adjustment, adjustment_reason, created_at)
         VALUES (?, 'out', ?, 'belanja_workshop', 'sablon_expense', ?, '', ?, 0, '', ?)`
      )
      .bind(
        spentAt,
        amount,
        expId,
        `Belanja workshop: ${title}${notes ? ' (' + notes + ')' : ''}`,
        ts
      )
      .run();

    if (deductMain && account) {
      await db
        .prepare(
          `INSERT INTO main_mutations
           (mutated_at, account_id, account_name, direction, amount, category,
            ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, 'out', ?, 'belanja_workshop', 'sablon_expense', ?, '', ?, 0, '', ?)`
        )
        .bind(spentAt, account.id, account.name, amount, expId, `Belanja workshop: ${title}`, ts)
        .run();
    }

    if (projectedBal < 0) {
      await createReconciliationFlag(db, {
        flag_type: 'sablon_negative_balance',
        entity_type: 'sablon_expense',
        entity_id: expId,
        severity: 'danger',
        message: `Saldo Mutasi Sablon minus (${formatRp(projectedBal)}) setelah belanja workshop "${title}".`,
        amount_diff: projectedBal,
      });
    }

    await writeAuditLog(db, {
      menu: 'mutasi_sablon',
      entity_type: 'sablon_expense',
      entity_id: expId,
      action: 'expense',
      new_value: { title, category, amount, deduct_main_account: Boolean(deductMain), account_name: account?.name || null },
      impact_summary: `Belanja workshop "${title}" ${formatRp(amount)}. Saldo Mutasi Sablon: ${formatRp(currentBal.balance)} → ${formatRp(projectedBal)}`,
      reason: notes || `Belanja workshop ${title}`,
    });

    return json({ data: { id: expId, sablon_balance: projectedBal } }, 201);
  }

  // ADJUST BELANJA WORKSHOP SABLON (no silent delete!)
  const expEditMatch = path.match(/^\/api\/mutations\/sablon\/expenses\/(\d+)$/);
  if (expEditMatch && method === 'PUT') {
    const expId = Number(expEditMatch[1]);
    const oldExp = await db.prepare(`SELECT * FROM sablon_expenses WHERE id = ?`).bind(expId).first();
    if (!oldExp) return notFound('Data belanja workshop tidak ditemukan');

    const body = await parseBody(request);
    const reason = String(body.reason || '').trim();
    if (!reason) return badRequest('Alasan koreksi wajib diisi');

    const title = String(body.title ?? oldExp.title).trim();
    const newAmount = toInt(body.amount ?? oldExp.amount);
    if (newAmount <= 0) return badRequest('Nominal koreksi belanja Sablon harus lebih dari Rp 0');
    const delta = newAmount - toInt(oldExp.amount);
    const ts = nowIso();

    const currentBal = await getSablonBalance(db);
    const projectedBal = currentBal.balance - delta;

    await db
      .prepare(`UPDATE sablon_expenses SET title = ?, amount = ?, notes = ?, updated_at = ? WHERE id = ?`)
      .bind(title, newAmount, String(body.notes ?? oldExp.notes).trim(), ts, expId)
      .run();

    if (delta !== 0) {
      await db
        .prepare(
          `INSERT INTO sablon_mutations
           (mutated_at, direction, amount, category, ref_type, ref_id, invoice_no,
            description, is_adjustment, adjustment_reason, created_at)
           VALUES (?, ?, ?, 'koreksi_belanja_workshop', 'sablon_expense', ?, '', ?, 1, ?, ?)`
        )
        .bind(
          ts,
          delta > 0 ? 'out' : 'in',
          Math.abs(delta),
          expId,
          `Koreksi belanja workshop "${title}" (${formatRp(oldExp.amount)} → ${formatRp(newAmount)})`,
          reason,
          ts
        )
        .run();

      if (oldExp.deduct_main_account && oldExp.account_id) {
        await db
          .prepare(
            `INSERT INTO main_mutations
             (mutated_at, account_id, account_name, direction, amount, category,
              ref_type, ref_id, invoice_no, description, is_adjustment, adjustment_reason, created_at)
             VALUES (?, ?, ?, ?, ?, 'koreksi_belanja_workshop', 'sablon_expense', ?, '', ?, 1, ?, ?)`
          )
          .bind(
            ts,
            oldExp.account_id,
            oldExp.account_name,
            delta > 0 ? 'out' : 'in',
            Math.abs(delta),
            expId,
            `Koreksi belanja workshop "${title}" (${formatRp(oldExp.amount)} → ${formatRp(newAmount)})`,
            reason,
            ts
          )
          .run();
      }
    }

    if (projectedBal < 0) {
      await createReconciliationFlag(db, {
        flag_type: 'sablon_negative_balance',
        entity_type: 'sablon_expense',
        entity_id: expId,
        severity: 'danger',
        message: `Saldo Mutasi Sablon minus (${formatRp(projectedBal)}) setelah koreksi belanja "${title}".`,
        amount_diff: projectedBal,
      });
    } else {
      await db
        .prepare(
          `UPDATE reconciliation_flags SET status = 'resolved', resolved_note = 'Saldo kembali >= 0', resolved_at = ?
           WHERE flag_type = 'sablon_negative_balance' AND status = 'open'`
        )
        .bind(ts)
        .run();
    }

    await writeAuditLog(db, {
      menu: 'mutasi_sablon',
      entity_type: 'sablon_expense',
      entity_id: expId,
      action: 'adjust',
      old_value: { title: oldExp.title, amount: oldExp.amount },
      new_value: { title, amount: newAmount },
      impact_summary: `Belanja workshop "${title}" dikoreksi ${formatRp(oldExp.amount)} → ${formatRp(newAmount)}. Saldo Sablon: ${formatRp(projectedBal)}`,
      reason,
    });

    return json({ data: { id: expId, sablon_balance: projectedBal } });
  }

  return null;
}
