import {
  json,
  badRequest,
  notFound,
  conflict,
  toInt,
  toFloat,
  nowIso,
  parseBody,
  writeAuditLog,
  getAccountBalances,
  getSisihanCategoryTotals,
} from '../db.js';

export async function handleMasterRoutes(request, env, path, method) {
  const db = env.DB;

  // ---------- CUSTOMERS ----------
  if (path === '/api/customers' && method === 'GET') {
    const { results } = await db
      .prepare(`SELECT * FROM customers ORDER BY is_active DESC, name ASC`)
      .all();
    return json({ data: results || [] });
  }

  if (path === '/api/customers' && method === 'POST') {
    const body = await parseBody(request);
    const name = String(body.name || '').trim();
    if (!name) return badRequest('Nama pemesan wajib diisi');

    const res = await db
      .prepare(
        `INSERT INTO customers (name, company_name, contact, address, notes, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        name,
        String(body.company_name || '').trim(),
        String(body.contact || '').trim(),
        String(body.address || '').trim(),
        String(body.notes || '').trim(),
        body.is_active === false || body.is_active === 0 ? 0 : 1,
        nowIso(),
        nowIso()
      )
      .run();

    const created = await db
      .prepare(`SELECT * FROM customers WHERE id = ?`)
      .bind(res.meta.last_row_id)
      .first();

    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'customer',
      entity_id: created.id,
      action: 'create',
      new_value: created,
      impact_summary: `Pelanggan baru "${created.name}" ditambahkan`,
      reason: String(body.reason || 'Penambahan master pelanggan'),
    });

    return json({ data: created }, 201);
  }

  const custMatch = path.match(/^\/api\/customers\/(\d+)$/);
  if (custMatch && method === 'PUT') {
    const id = Number(custMatch[1]);
    const oldRow = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first();
    if (!oldRow) return notFound('Pelanggan tidak ditemukan');

    const body = await parseBody(request);
    const name = String(body.name ?? oldRow.name).trim();
    if (!name) return badRequest('Nama pemesan wajib diisi');
    const reason = String(body.reason || '').trim();
    if (!reason) return badRequest('Alasan perubahan wajib diisi saat mengedit data pelanggan');

    await db
      .prepare(
        `UPDATE customers
         SET name = ?, company_name = ?, contact = ?, address = ?, notes = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        name,
        String(body.company_name ?? oldRow.company_name).trim(),
        String(body.contact ?? oldRow.contact).trim(),
        String(body.address ?? oldRow.address).trim(),
        String(body.notes ?? oldRow.notes).trim(),
        body.is_active === undefined ? oldRow.is_active : body.is_active ? 1 : 0,
        nowIso(),
        id
      )
      .run();

    const updated = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first();

    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'customer',
      entity_id: id,
      action: 'update',
      old_value: oldRow,
      new_value: updated,
      impact_summary: `Data pelanggan "${updated.name}" diperbarui (snapshot invoice lama tetap aman)`,
      reason,
    });

    return json({ data: updated });
  }

  // ---------- PRODUCTS ----------
  if (path === '/api/products' && method === 'GET') {
    const { results } = await db
      .prepare(`SELECT * FROM products ORDER BY is_active DESC, code ASC`)
      .all();
    return json({ data: results || [] });
  }

  if (path === '/api/products' && method === 'POST') {
    const body = await parseBody(request);
    const code = String(body.code || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    if (!code || !name) return badRequest('Kode dan nama produk wajib diisi');

    const dup = await db.prepare(`SELECT id FROM products WHERE code = ?`).bind(code).first();
    if (dup) return conflict(`Kode produk "${code}" sudah digunakan`);

    const res = await db
      .prepare(
        `INSERT INTO products (code, name, category, default_price, default_hpp, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        code,
        name,
        String(body.category || '').trim(),
        Math.max(0, toInt(body.default_price)),
        Math.max(0, toInt(body.default_hpp)),
        body.is_active === false || body.is_active === 0 ? 0 : 1,
        nowIso(),
        nowIso()
      )
      .run();

    const created = await db
      .prepare(`SELECT * FROM products WHERE id = ?`)
      .bind(res.meta.last_row_id)
      .first();

    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'product',
      entity_id: created.id,
      action: 'create',
      new_value: created,
      impact_summary: `Produk baru "${created.code} - ${created.name}" ditambahkan`,
      reason: String(body.reason || 'Penambahan master produk'),
    });

    return json({ data: created }, 201);
  }

  const prodMatch = path.match(/^\/api\/products\/(\d+)$/);
  if (prodMatch && method === 'PUT') {
    const id = Number(prodMatch[1]);
    const oldRow = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first();
    if (!oldRow) return notFound('Produk tidak ditemukan');

    const body = await parseBody(request);
    const code = String(body.code ?? oldRow.code).trim().toUpperCase();
    const name = String(body.name ?? oldRow.name).trim();
    if (!code || !name) return badRequest('Kode dan nama produk wajib diisi');

    const reason = String(body.reason || '').trim();
    if (!reason) return badRequest('Alasan perubahan wajib diisi saat mengedit produk');

    const dup = await db
      .prepare(`SELECT id FROM products WHERE code = ? AND id != ?`)
      .bind(code, id)
      .first();
    if (dup) return conflict(`Kode produk "${code}" sudah digunakan produk lain`);

    await db
      .prepare(
        `UPDATE products
         SET code = ?, name = ?, category = ?, default_price = ?, default_hpp = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        code,
        name,
        String(body.category ?? oldRow.category).trim(),
        Math.max(0, toInt(body.default_price ?? oldRow.default_price)),
        Math.max(0, toInt(body.default_hpp ?? oldRow.default_hpp)),
        body.is_active === undefined ? oldRow.is_active : body.is_active ? 1 : 0,
        nowIso(),
        id
      )
      .run();

    const updated = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first();

    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'product',
      entity_id: id,
      action: 'update',
      old_value: oldRow,
      new_value: updated,
      impact_summary: `Produk "${updated.code} - ${updated.name}" diperbarui`,
      reason,
    });

    return json({ data: updated });
  }

  // ---------- ACCOUNTS ----------
  if (path === '/api/accounts' && method === 'GET') {
    const accounts = await getAccountBalances(db);
    return json({ data: accounts });
  }

  if (path === '/api/accounts' && method === 'POST') {
    const body = await parseBody(request);
    const name = String(body.name || '').trim();
    if (!name) return badRequest('Nama rekening wajib diisi');
    const code = String(body.code || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')).trim();

    const dup = await db
      .prepare(`SELECT id FROM accounts WHERE code = ? OR name = ?`)
      .bind(code, name)
      .first();
    if (dup) return conflict(`Rekening "${name}" sudah ada`);

    const res = await db
      .prepare(
        `INSERT INTO accounts (code, name, account_number, holder_name, opening_balance, is_active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 99, ?, ?)`
      )
      .bind(
        code,
        name,
        String(body.account_number || '').trim(),
        String(body.holder_name || '').trim(),
        toInt(body.opening_balance),
        body.is_active === false || body.is_active === 0 ? 0 : 1,
        nowIso(),
        nowIso()
      )
      .run();

    const created = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(res.meta.last_row_id).first();
    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'account',
      entity_id: created.id,
      action: 'create',
      new_value: created,
      impact_summary: `Rekening baru "${created.name}" ditambahkan`,
      reason: String(body.reason || 'Penambahan rekening kas/bank'),
    });
    return json({ data: created }, 201);
  }

  const accMatch = path.match(/^\/api\/accounts\/(\d+)$/);
  if (accMatch && method === 'PUT') {
    const id = Number(accMatch[1]);
    const oldRow = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(id).first();
    if (!oldRow) return notFound('Rekening tidak ditemukan');

    const body = await parseBody(request);
    const reason = String(body.reason || '').trim();
    if (!reason) return badRequest('Alasan perubahan wajib diisi saat mengedit rekening');

    await db
      .prepare(
        `UPDATE accounts
         SET name = ?, account_number = ?, holder_name = ?, opening_balance = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        String(body.name ?? oldRow.name).trim(),
        String(body.account_number ?? oldRow.account_number).trim(),
        String(body.holder_name ?? oldRow.holder_name).trim(),
        toInt(body.opening_balance ?? oldRow.opening_balance),
        body.is_active === undefined ? oldRow.is_active : body.is_active ? 1 : 0,
        nowIso(),
        id
      )
      .run();

    const updated = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(id).first();
    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'account',
      entity_id: id,
      action: 'update',
      old_value: oldRow,
      new_value: updated,
      impact_summary: `Rekening "${updated.name}" diperbarui (saldo awal: ${oldRow.opening_balance} → ${updated.opening_balance})`,
      reason,
    });
    return json({ data: updated });
  }

  // ---------- SISIHAN CATEGORIES ----------
  if (path === '/api/sisihan-categories' && method === 'GET') {
    const rows = await getSisihanCategoryTotals(db);
    return json({ data: rows });
  }

  const sisCatMatch = path.match(/^\/api\/sisihan-categories\/(\d+)$/);
  if (sisCatMatch && method === 'PUT') {
    const id = Number(sisCatMatch[1]);
    const oldRow = await db.prepare(`SELECT * FROM sisihan_categories WHERE id = ?`).bind(id).first();
    if (!oldRow) return notFound('Pos sisihan tidak ditemukan');

    const body = await parseBody(request);
    const reason = String(body.reason || '').trim();
    if (!reason) return badRequest('Alasan perubahan wajib diisi saat mengubah konfigurasi pos sisihan');

    const pct = toFloat(body.percentage ?? oldRow.percentage);
    if (pct < 0 || pct > 100) return badRequest('Persentase sisihan harus antara 0 dan 100');

    await db
      .prepare(
        `UPDATE sisihan_categories
         SET name = ?, percentage = ?, description = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        String(body.name ?? oldRow.name).trim(),
        pct,
        String(body.description ?? oldRow.description).trim(),
        body.is_active === undefined ? oldRow.is_active : body.is_active ? 1 : 0,
        nowIso(),
        id
      )
      .run();

    const updated = await db.prepare(`SELECT * FROM sisihan_categories WHERE id = ?`).bind(id).first();
    await writeAuditLog(db, {
      menu: 'master_data',
      entity_type: 'sisihan_category',
      entity_id: id,
      action: 'update',
      old_value: oldRow,
      new_value: updated,
      impact_summary: `Konfigurasi pos "${updated.name}" diubah (${oldRow.percentage}% → ${updated.percentage}%). Berlaku untuk alokasi baru / saat hitung ulang.`,
      reason,
    });
    return json({ data: updated });
  }

  return null;
}
