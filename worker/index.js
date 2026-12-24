import { json, notFound } from './db.js';
import { handleMasterRoutes } from './routes/master.js';
import { handleTransactionRoutes } from './routes/transactions.js';
import { handlePaymentRoutes } from './routes/payments.js';
import { handleCostRoutes } from './routes/costs.js';
import { handlePayoutRoutes } from './routes/payouts.js';
import { handleSisihanRoutes } from './routes/sisihan.js';
import { handleMutationRoutes } from './routes/mutations.js';
import { handleAuditAndDashboardRoutes } from './routes/audit.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS' && path.startsWith('/api/')) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    if (path.startsWith('/api/')) {
      try {
        if (path === '/api/health' && method === 'GET') {
          await env.DB.prepare('SELECT 1').first();
          return json({ ok: true, service: 'transaksi-ap', database: 'd1-connected' });
        }

        const handlers = [
          handleAuditAndDashboardRoutes,
          handleMasterRoutes,
          handleTransactionRoutes,
          handlePaymentRoutes,
          handleCostRoutes,
          handlePayoutRoutes,
          handleSisihanRoutes,
          handleMutationRoutes,
        ];

        for (const handler of handlers) {
          const response = await handler(request, env, path, method, url);
          if (response) return response;
        }

        return notFound(`Endpoint tidak ditemukan: ${method} ${path}`);
      } catch (err) {
        console.error('API Error:', err);
        const message = err?.message || 'Terjadi kesalahan internal pada server';
        return json({ error: message }, 500);
      }
    }

    // Serve static PWA files from /src via Cloudflare Assets binding
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Assets binding tidak tersedia', { status: 404 });
  },
};
