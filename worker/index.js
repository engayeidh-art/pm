// مدار المشاريع — Cloudflare Worker: password gate + sync API (KV) + static assets.
// Secrets (Worker secrets, never in git): APP_PASSWORD, SESSION_SECRET.
const COOKIE = 'mp_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const STORES = new Set(['projects', 'templates', 'workbooks']);
const MAX_BODY = 20 * 1024 * 1024; // KV value limit is 25 MB
const enc = new TextEncoder();

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}

async function safeEqual(a, b) {
  const [da, db] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const x = new Uint8Array(da), y = new Uint8Array(db);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

function getCookie(req, name) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
}

async function isAuthed(req, env) {
  const v = getCookie(req, COOKIE);
  if (!v || !env.SESSION_SECRET) return false;
  const [exp, sig] = v.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await hmac(env.SESSION_SECRET, 'v1.' + exp));
}

const secHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...secHeaders } });

function loginPage(error) {
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><title>مدار المشاريع — دخول</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#F5F5F7;color:#1D1D1F;
font-family:-apple-system,BlinkMacSystemFont,"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;padding:20px}
.card{width:100%;max-width:380px;background:#fff;border-radius:24px;padding:32px 28px;box-shadow:0 8px 40px rgba(0,0,0,.08)}
h1{font-size:22px;margin:0 0 6px}p{margin:0 0 22px;color:#6E6E73;font-size:14px}
input{width:100%;min-height:48px;border:1px solid #D2D2D7;border-radius:14px;padding:0 16px;font-size:16px;background:#F5F5F7;outline:none}
input:focus{border-color:#0055D4;background:#fff}
button{width:100%;min-height:48px;margin-top:14px;border:0;border-radius:14px;background:#0055D4;color:#fff;font-size:16px;font-weight:600;cursor:pointer}
.err{margin-top:12px;color:#D70015;font-size:13px}
</style></head><body><form class="card" method="POST" action="/login">
<h1>مدار المشاريع</h1><p>أدخل كلمة المرور للمتابعة</p>
<input type="password" name="password" placeholder="كلمة المرور" autocomplete="current-password" autofocus required>
<button type="submit">دخول</button>${error ? '<div class="err" role="alert">كلمة المرور غير صحيحة</div>' : ''}
</form></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...secHeaders } });
}

async function handleSync(req, env, url) {
  if (req.method !== 'GET' && req.headers.get('X-Requested-With') !== 'madar') return json({ error: 'bad request' }, 400);
  const parts = url.pathname.split('/').filter(Boolean); // api sync [store id]
  if (parts.length === 3 && parts[2] === 'index' && req.method === 'GET') {
    const items = [];
    let cursor;
    do {
      const page = await env.DATA.list({ prefix: 'o:', cursor });
      for (const k of page.keys) {
        const [, store, ...rest] = k.name.split(':');
        items.push({ store, id: rest.join(':'), updatedAt: k.metadata?.u || '', deleted: !!k.metadata?.d });
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return json({ items });
  }
  if (parts.length !== 4) return json({ error: 'not found' }, 404);
  const [, , store, rawId] = parts;
  const id = decodeURIComponent(rawId);
  if (!STORES.has(store) || !id || id.length > 200 || id.includes(':')) return json({ error: 'bad store or id' }, 400);
  const key = `o:${store}:${id}`;

  if (req.method === 'GET') {
    const { value, metadata } = await env.DATA.getWithMetadata(key);
    if (value == null || metadata?.d) return json({ error: 'not found' }, 404);
    return new Response(value, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Updated-At': metadata?.u || '', ...secHeaders } });
  }
  if (req.method === 'PUT') {
    const updatedAt = req.headers.get('X-Updated-At') || new Date().toISOString();
    const len = Number(req.headers.get('Content-Length') || 0);
    if (len > MAX_BODY) return json({ error: 'too large' }, 413);
    const body = await req.text();
    if (body.length > MAX_BODY) return json({ error: 'too large' }, 413);
    const { metadata } = await env.DATA.getWithMetadata(key);
    if (metadata?.u && metadata.u > updatedAt) return json({ ok: true, stale: true });
    await env.DATA.put(key, body, { metadata: { u: updatedAt, d: 0 } });
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    const now = new Date().toISOString();
    await env.DATA.put(key, '', { metadata: { u: now, d: 1 }, expirationTtl: 60 * 60 * 24 * 90 });
    return json({ ok: true });
  }
  return json({ error: 'method not allowed' }, 405);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === '/login' && req.method === 'POST') {
      const form = await req.formData().catch(() => null);
      const pw = String((form && form.get('password')) || '');
      if (env.APP_PASSWORD && env.SESSION_SECRET && (await safeEqual(pw, env.APP_PASSWORD))) {
        const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
        const sig = await hmac(env.SESSION_SECRET, 'v1.' + exp);
        return new Response(null, {
          status: 303,
          headers: { Location: '/', 'Set-Cookie': `${COOKIE}=${exp}.${sig}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`, ...secHeaders },
        });
      }
      await new Promise((r) => setTimeout(r, 700)); // slow down brute force
      return loginPage(true);
    }
    if (url.pathname === '/logout') {
      return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`, ...secHeaders } });
    }

    if (!(await isAuthed(req, env))) {
      if (url.pathname.startsWith('/api/')) return json({ error: 'unauthorized' }, 401);
      return loginPage(false);
    }

    if (url.pathname.startsWith('/api/sync/')) return handleSync(req, env, url);
    if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
    return env.ASSETS.fetch(req);
  },
};
