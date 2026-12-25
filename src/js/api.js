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
  try {
    res = await fetch(path, opts);
  } catch (err) {
    if (controller?.signal.aborted) {
      throw new Error('Permintaan ke server melebihi 15 detik. Periksa koneksi atau reload halaman.');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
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
