import {
  json,
  badRequest,
  notFound,
  conflict,
  toInt,
  nowIso,
  formatRp,
  parseBody,
  writeAuditLog,
  computePaymentStatus,
  computePayoutStatus,
  previewSisihanForProfit,
  syncSisihanAllocations,
  getTransactionDetail,
} from '../db.js';

const VALID_ORDER_STATUS = ['belum transaksi', 'produksi', 'ready', 'selesai'];

async function generateInvoiceNo(db, dateStr) {
  const cleanDate = String(dateStr || nowIso().slice(0, 10));
  const ym = cleanDate.slice(0, 7).replace('-', '');
  const prefix = `INV-${ym}-`;
  const row = await db
    .prepare(`SELECT invoice_no FROM transactions WHERE invoice_no LIKE ? ORDER BY invoice_no DESC LIMIT 1`)
    .bind(`${prefix}%`)
    .first();

  let nextNum = 1;
  if (row?.invoice_no) {
    const match = row.invoice_no.match(/(\d+)$/);
    if (match) nextNum = Number(match[1]) + 1;
  }
  return `${prefix}${String(nextNum).padStart(3, '0')}`;
}

export async function handleTransactionRoutes(request, env, path, method, url) {
  const db = env.DB;

  if (path === '/api/transactions/next-invoice' && method === 'GET') {
    const dateParam = url.searchParams.get('date') || nowIso().slice(0, 10);
    const invoice_no = await generateInvoiceNo(db, dateParam);
    return json({ invoice_no });
  }

  // LIST TRANSACTIONS
  if (path === '/api/transactions' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const orderStatus = url.searchParams.get('order_status') || '';
    const paymentStatus = url.searchParams.get('payment_status') || '';

    const { results } = await db
      .prepare(
        `SELECT t.*,
                IFNULL((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.id), 0) AS total_paid,
                IFNULL((SELECT SUM(po.amount) FROM payouts po WHERE po.transaction_id = t.id), 0) AS total_payout,
                IFNULL((SELECT COUNT(*) FROM transaction_items ti WHERE ti.transaction_id = t.id), 0) AS item_count,
                IFNULL((SELECT SUM(ti.hpp_total) FROM transaction_items ti WHERE ti.transaction_id = t.id), 0) AS items_hpp_total,
                tc.total_goods_cost AS saved_goods_cost,
                tc.sablon_cost,
                tc.shipping_cost,
                tc.fixed_cost,
                tc.other_cost,
                tc.total_cost AS saved_total_cost,
                tc.profit AS saved_profit,
                IFNULL((SELECT SUM(sa.allocated_amount) FROM sisihan_allocations sa WHERE sa.transaction_id = t.id), 0) AS total_sisihan
         FROM transactions t
         LEFT JOIN transaction_costs tc ON tc.transaction_id = t.id
         ORDER BY t.transaction_date DESC, t.id DESC`
      )
      .all();

    let rows = (results || []).map((r) => {
      const totalGoodsCost = r.saved_goods_cost !== null ? toInt(r.saved_goods_cost) : toInt(r.items_hpp_total);
      const sablonCost = toInt(r.sablon_cost);
      const shippingCost = toInt(r.shipping_cost);
      const fixedCost = toInt(r.fixed_cost);
      const otherCost = toInt(r.other_cost);
      const totalCost = totalGoodsCost + sablonCost + shippingCost + fixedCost + otherCost;
      const profit = toInt(r.total_amount) - totalCost;
      const totalSisihan = toInt(r.total_sisihan);
      const netProfit = profit - totalSisihan;
      const totalPaid = toInt(r.total_paid);
      const totalPayout = toInt(r.total_payout);

      return {
        ...r,
        total_qty: toInt(r.total_qty),
        total_amount: toInt(r.total_amount),
        total_paid: totalPaid,
        payment_diff: totalPaid - toInt(r.total_amount),
        payment_status: computePaymentStatus(r.total_amount, totalPaid),
        total_goods_cost: totalGoodsCost,
        sablon_cost: sablonCost,
        shipping_cost: shippingCost,
        fixed_cost: fixedCost,
        other_cost: otherCost,
        total_cost: totalCost,
        profit,
        total_payout: totalPayout,
        payout_diff: totalPayout - totalGoodsCost,
        payout_status: computePayoutStatus(totalGoodsCost, totalPayout),
        total_sisihan: totalSisihan,
        net_profit: netProfit,
        has_saved_cost: r.saved_total_cost !== null,
      };
    });

    if (orderStatus) rows = rows.filter((r) => r.order_status === orderStatus);
    if (paymentStatus) rows = rows.filter((r) => r.payment_status === paymentStatus);
    if (q) {
      rows = rows.filter(
        (r) =>
          r.invoice_no.toLowerCase().includes(q) ||
          r.customer_name.toLowerCase().includes(q) ||
          r.company_name.toLowerCase().includes(q) ||
          r.notes.toLowerCase().includes(q)
      );
    }

    return json({ data: rows });
  }

  // DETAIL
  const detailMatch = path.match(/^\/api\/transactions\/(\d+)$/);
  if (detailMatch && method === 'GET') {
    const id = Number(detailMatch[1]);
    const detail = await getTransactionDetail(db, id);
    if (!detail) return notFound('Transaksi tidak ditemukan');
    return json({ data: detail });
  }

  // CREATE TRANSACTION (MULTI-ITEM)
  if (path === '/api/transactions' && method === 'POST') {
    const body = await parseBody(request);
    const itemsInput = Array.isArray(body.items) ? body.items : [];
    if (itemsInput.length === 0) {
      return badRequest('Minimal 1 item pesanan wajib ditambahkan');
    }

    const txDate = String(body.transaction_date || nowIso().slice(0, 10)).trim();
    const invoiceNo = String(body.invoice_no || '').trim() || (await generateInvoiceNo(db, txDate));
    const dup = await db.prepare(`SELECT id FROM transactions WHERE invoice_no = ?`).bind(invoiceNo).first();
    if (dup) return conflict(`No. Invoice "${invoiceNo}" sudah digunakan`);

    let customerId = body.customer_id ? Number(body.customer_id) : null;
    let customerName = String(body.customer_name || '').trim();
    let companyName = String(body.company_name || '').trim();

    if (customerId) {
      const cust = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(customerId).first();
      if (cust) {
        customerName = customerName || cust.name;
        companyName = companyName || cust.company_name || '';
      } else {
        customerId = null;
      }
    }
    if (!customerName) return badRequest('Nama pemesan wajib dipilih/diisi');

    const orderStatus = VALID_ORDER_STATUS.includes(body.order_status)
      ? body.order_status
      : 'belum transaksi';

    // Validate & normalize items
    const normalizedItems = [];
    let totalQty = 0;
    let totalAmount = 0;
    let defaultGoodsCost = 0;

    for (let i = 0; i < itemsInput.length; i++) {
      const raw = itemsInput[i];
      const qty = Math.max(1, toInt(raw.qty, 1));
      const unitPrice = Math.max(0, toInt(raw.unit_price, 0));
      let productId = raw.product_id ? Number(raw.product_id) : null;
      let itemName = String(raw.item_name || '').trim();
      let itemCode = String(raw.item_code || '').trim();
      let category = String(raw.category || '').trim();
      let hppUnit = raw.hpp_unit !== undefined && raw.hpp_unit !== '' ? Math.max(0, toInt(raw.hpp_unit)) : null;

      if (productId) {
        const prod = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(productId).first();
        if (prod) {
          itemName = itemName || prod.name;
          itemCode = itemCode || prod.code;
          category = category || prod.category;
          if (hppUnit === null) hppUnit = toInt(prod.default_hpp);
        } else {
          productId = null;
        }
      }
      if (!itemName) return badRequest(`Nama produk pada baris #${i + 1} wajib diisi`);
      if (hppUnit === null) hppUnit = 0;

      const subtotal = qty * unitPrice;
      const hppTotal = qty * hppUnit;
      totalQty += qty;
      totalAmount += subtotal;
      defaultGoodsCost += hppTotal;

      normalizedItems.push({
        product_id: productId,
        item_code: itemCode,
        item_name: itemName,
        category,
        notes: String(raw.notes || '').trim(),
        qty,
        unit_price: unitPrice,
        subtotal,
        hpp_unit: hppUnit,
        hpp_total: hppTotal,
        sort_order: i + 1,
      });
    }

    const ts = nowIso();
    const res = await db
      .prepare(
        `INSERT INTO transactions
         (invoice_no, transaction_date, customer_id, customer_name, company_name,
          order_status, notes, total_qty, total_amount, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        invoiceNo,
        txDate,
        customerId,
        customerName,
        companyName,
        orderStatus,
        String(body.notes || '').trim(),
        totalQty,
        totalAmount,
        ts,
        ts
      )
      .run();

    const txId = res.meta.last_row_id;

    for (const item of normalizedItems) {
      await db
        .prepare(
          `INSERT INTO transaction_items
           (transaction_id, product_id, item_code, item_name, category, notes,
            qty, unit_price, subtotal, hpp_unit, hpp_total, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          txId,
          item.product_id,
          item.item_code,
          item.item_name,
          item.category,
          item.notes,
          item.qty,
          item.unit_price,
          item.subtotal,
          item.hpp_unit,
          item.hpp_total,
          item.sort_order
        )
        .run();
    }

    await writeAuditLog(db, {
      menu: 'transaksi',
      entity_type: 'transaction',
      entity_id: txId,
      invoice_no: invoiceNo,
      action: 'create',
      new_value: {
        invoice_no: invoiceNo,
        customer_name: customerName,
        order_status: orderStatus,
        total_qty: totalQty,
        total_amount: totalAmount,
        items_count: normalizedItems.length,
      },
      impact_summary: `Transaksi baru ${normalizedItems.length} item (${totalQty} pcs), total ${formatRp(totalAmount)}, estimasi HPP barang ${formatRp(defaultGoodsCost)}`,
      reason: String(body.reason || 'Pembuatan transaksi baru'),
    });

    const detail = await getTransactionDetail(db, txId);
    return json({ data: detail }, 201);
  }

  // PREVIEW EDIT TRANSACTION
  const previewMatch = path.match(/^\/api\/transactions\/(\d+)\/preview$/);
  if (previewMatch && method === 'POST') {
    const id = Number(previewMatch[1]);
    const current = await getTransactionDetail(db, id);
    if (!current) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const itemsInput = Array.isArray(body.items) ? body.items : current.items;

    let newQty = 0;
    let newAmount = 0;
    let newGoodsCost = 0;

    for (let i = 0; i < itemsInput.length; i++) {
      const it = itemsInput[i];
      const qty = Math.max(1, toInt(it.qty, 1));
      const unitPrice = Math.max(0, toInt(it.unit_price, 0));
      const hppUnit = it.hpp_unit !== undefined ? Math.max(0, toInt(it.hpp_unit)) : toInt(current.items[i]?.hpp_unit);
      newQty += qty;
      newAmount += qty * unitPrice;
      newGoodsCost += qty * hppUnit;
    }

    const oldPaymentStatus = current.payment_status;
    const newPaymentStatus = computePaymentStatus(newAmount, current.total_paid);
    const newTotalCost =
      newGoodsCost + current.sablon_cost + current.shipping_cost + current.fixed_cost + current.other_cost;
    const newProfit = newAmount - newTotalCost;
    const oldPayoutStatus = current.payout_status;
    const newPayoutStatus = computePayoutStatus(newGoodsCost, current.total_payout);

    const warnings = [];
    if (newAmount !== current.total_amount && current.total_paid > 0) {
      warnings.push(
        `Status pembayaran berubah dari "${oldPaymentStatus}" → "${newPaymentStatus}" (sudah dibayar ${formatRp(current.total_paid)}).`
      );
    }
    if (newGoodsCost !== current.total_goods_cost && current.total_payout > 0) {
      warnings.push(
        `Total biaya barang berubah (${formatRp(current.total_goods_cost)} → ${formatRp(newGoodsCost)}), status payout: "${oldPayoutStatus}" → "${newPayoutStatus}".`
      );
    }

    let sisihanPreview = null;
    if (current.has_saved_cost) {
      sisihanPreview = await previewSisihanForProfit(db, id, newProfit);
      warnings.push(...sisihanPreview.warnings);
    }

    return json({
      data: {
        invoice_no: current.invoice_no,
        old_qty: current.total_qty,
        new_qty: newQty,
        old_amount: current.total_amount,
        new_amount: newAmount,
        delta_amount: newAmount - current.total_amount,
        old_payment_status: oldPaymentStatus,
        new_payment_status: newPaymentStatus,
        old_goods_cost: current.total_goods_cost,
        new_goods_cost: newGoodsCost,
        old_profit: current.profit,
        new_profit: newProfit,
        old_payout_status: oldPayoutStatus,
        new_payout_status: newPayoutStatus,
        sisihan_preview: sisihanPreview,
        warnings,
      },
    });
  }

  // UPDATE TRANSACTION (REQUIRES REASON)
  if (detailMatch && method === 'PUT') {
    const id = Number(detailMatch[1]);
    const current = await getTransactionDetail(db, id);
    if (!current) return notFound('Transaksi tidak ditemukan');

    const body = await parseBody(request);
    const reason = String(body.reason || '').trim();
    if (!reason) {
      return badRequest('Alasan perubahan wajib diisi saat mengedit transaksi yang sudah tersimpan');
    }

    const invoiceNo = String(body.invoice_no ?? current.invoice_no).trim();
    if (invoiceNo !== current.invoice_no) {
      const dup = await db
        .prepare(`SELECT id FROM transactions WHERE invoice_no = ? AND id != ?`)
        .bind(invoiceNo, id)
        .first();
      if (dup) return conflict(`No. Invoice "${invoiceNo}" sudah digunakan`);
    }

    const itemsInput = Array.isArray(body.items) ? body.items : null;
    if (itemsInput && itemsInput.length === 0) {
      return badRequest('Transaksi harus memiliki minimal 1 item');
    }

    let customerId = body.customer_id !== undefined ? (body.customer_id ? Number(body.customer_id) : null) : current.customer_id;
    let customerName = String(body.customer_name ?? current.customer_name).trim();
    let companyName = String(body.company_name ?? current.company_name).trim();
    if (customerId && customerId !== current.customer_id) {
      const cust = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(customerId).first();
      if (cust) {
        customerName = body.customer_name ? customerName : cust.name;
        companyName = body.company_name !== undefined ? companyName : cust.company_name || '';
      }
    }

    const orderStatus = VALID_ORDER_STATUS.includes(body.order_status)
      ? body.order_status
      : current.order_status;

    const ts = nowIso();
    let totalQty = current.total_qty;
    let totalAmount = current.total_amount;
    let newGoodsCost = current.total_goods_cost;

    if (itemsInput) {
      totalQty = 0;
      totalAmount = 0;
      newGoodsCost = 0;
      const normalized = [];

      for (let i = 0; i < itemsInput.length; i++) {
        const raw = itemsInput[i];
        const qty = Math.max(1, toInt(raw.qty, 1));
        const unitPrice = Math.max(0, toInt(raw.unit_price, 0));
        const hppUnit =
          raw.hpp_unit !== undefined && raw.hpp_unit !== ''
            ? Math.max(0, toInt(raw.hpp_unit))
            : toInt(current.items[i]?.hpp_unit);
        const subtotal = qty * unitPrice;
        const hppTotal = qty * hppUnit;
        totalQty += qty;
        totalAmount += subtotal;
        newGoodsCost += hppTotal;

        normalized.push({
          product_id: raw.product_id ? Number(raw.product_id) : null,
          item_code: String(raw.item_code || '').trim(),
          item_name: String(raw.item_name || '').trim(),
          category: String(raw.category || '').trim(),
          notes: String(raw.notes || '').trim(),
          qty,
          unit_price: unitPrice,
          subtotal,
          hpp_unit: hppUnit,
          hpp_total: hppTotal,
          sort_order: i + 1,
        });
      }

      if (normalized.some((n) => !n.item_name)) {
        return badRequest('Semua item wajib memiliki nama produk');
      }

      await db.prepare(`DELETE FROM transaction_items WHERE transaction_id = ?`).bind(id).run();
      for (const item of normalized) {
        await db
          .prepare(
            `INSERT INTO transaction_items
             (transaction_id, product_id, item_code, item_name, category, notes,
              qty, unit_price, subtotal, hpp_unit, hpp_total, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            item.product_id,
            item.item_code,
            item.item_name,
            item.category,
            item.notes,
            item.qty,
            item.unit_price,
            item.subtotal,
            item.hpp_unit,
            item.hpp_total,
            item.sort_order
          )
          .run();
      }
    }

    await db
      .prepare(
        `UPDATE transactions
         SET invoice_no = ?, transaction_date = ?, customer_id = ?, customer_name = ?,
             company_name = ?, order_status = ?, notes = ?, total_qty = ?, total_amount = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        invoiceNo,
        String(body.transaction_date ?? current.transaction_date).trim(),
        customerId,
        customerName,
        companyName,
        orderStatus,
        String(body.notes ?? current.notes).trim(),
        totalQty,
        totalAmount,
        ts,
        id
      )
      .run();

    // Sinkronkan biaya & alokasi sisihan jika transaksi sudah punya catatan biaya
    let impactParts = [];
    if (totalAmount !== current.total_amount) {
      impactParts.push(`Total transaksi ${formatRp(current.total_amount)} → ${formatRp(totalAmount)}`);
    }
    if (orderStatus !== current.order_status) {
      impactParts.push(`Status pesanan "${current.order_status}" → "${orderStatus}"`);
    }

    if (current.has_saved_cost) {
      const newTotalCost =
        newGoodsCost + current.sablon_cost + current.shipping_cost + current.fixed_cost + current.other_cost;
      const newProfit = totalAmount - newTotalCost;
      await db
        .prepare(
          `UPDATE transaction_costs
           SET total_goods_cost = ?, total_cost = ?, profit = ?, updated_at = ?
           WHERE transaction_id = ?`
        )
        .bind(newGoodsCost, newTotalCost, newProfit, ts, id)
        .run();

      if (newProfit !== current.profit && current.sisihan_allocations.length > 0) {
        const sisRes = await syncSisihanAllocations(db, {
          transactionId: id,
          invoiceNo,
          newProfit,
          reason,
          isAdjustment: true,
          mutatedAt: ts,
        });
        impactParts.push(`Profit ${formatRp(current.profit)} → ${formatRp(newProfit)}, Sisihan disesuaikan ke ${formatRp(sisRes.total_sisihan)}`);
      }
    }

    await writeAuditLog(db, {
      menu: 'transaksi',
      entity_type: 'transaction',
      entity_id: id,
      invoice_no: invoiceNo,
      action: 'update',
      old_value: {
        invoice_no: current.invoice_no,
        order_status: current.order_status,
        total_qty: current.total_qty,
        total_amount: current.total_amount,
        customer_name: current.customer_name,
      },
      new_value: {
        invoice_no: invoiceNo,
        order_status: orderStatus,
        total_qty: totalQty,
        total_amount: totalAmount,
        customer_name: customerName,
      },
      impact_summary: impactParts.join('; ') || 'Detail/catatan transaksi diperbarui',
      reason,
    });

    const updated = await getTransactionDetail(db, id);
    return json({ data: updated });
  }

  return null;
}
