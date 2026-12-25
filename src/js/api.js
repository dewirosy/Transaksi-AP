/**
 * Thin fetch client untuk berkomunikasi dengan Cloudflare Workers API (/api/*)
 */

async function request(method, path, body = null) {
  const opts = {
    method,
    headers: { Accept: 'application/json' },
  };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (controller) opts.signal = controller.signal;
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 15000)
    : null;

  let res;
  let lastError = null;
  const attempts = method === 'GET' ? 2 : 1;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      res = await fetch(path, opts);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (controller?.signal.aborted) break;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  if (timeoutId) clearTimeout(timeoutId);
  if (!res) {
    if (controller?.signal.aborted) {
      throw new Error('Permintaan ke server melebihi 15 detik. Periksa koneksi atau reload halaman.');
    }
    if (!navigator.onLine) {
      throw new Error('Perangkat sedang offline. Sambungkan internet untuk sinkronisasi Cloudflare D1.');
    }
    throw new Error(
      lastError?.message
        ? `Tidak dapat menyambung ke Cloudflare D1: ${lastError.message}`
        : 'Tidak dapat menyambung ke Cloudflare D1. Periksa koneksi, DNS, atau jaringan yang digunakan.'
    );
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const err = new Error(payload?.error || `Permintaan gagal (${res.status})`);
    err.status = res.status;
    err.payload = payload;
    throw err;
  }

  return payload;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
};
