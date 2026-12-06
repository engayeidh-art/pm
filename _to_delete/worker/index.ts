interface Env {
  MADAR_KV: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
  };
  SYNC_PASSKEY?: string;
}

interface SyncProjectStub {
  id: string;
  updatedAt: string;
  [key: string]: unknown;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Madar-Key',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const passkey = request.headers.get('X-Madar-Key') ?? '';
    if (env.SYNC_PASSKEY && passkey !== env.SYNC_PASSKEY) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const url = new URL(request.url);
    if (url.pathname !== '/sync') {
      return jsonResponse({ ok: true, service: 'madar-cloud-sync' });
    }

    const bucketKey = `projects:${passkey || 'default'}`;

    if (request.method === 'GET') {
      const raw = await env.MADAR_KV.get(bucketKey);
      const projects: SyncProjectStub[] = raw ? JSON.parse(raw) : [];
      return jsonResponse({ projects, syncedAt: new Date().toISOString() });
    }

    if (request.method === 'PUT') {
      const payload = (await request.json()) as { projects?: SyncProjectStub[] };
      const incoming = Array.isArray(payload.projects) ? payload.projects : [];
      const rawExisting = await env.MADAR_KV.get(bucketKey);
      const existing: SyncProjectStub[] = rawExisting ? JSON.parse(rawExisting) : [];

      const merged = new Map<string, SyncProjectStub>();
      for (const p of existing) merged.set(p.id, p);
      for (const p of incoming) {
        const prev = merged.get(p.id);
        if (!prev || String(p.updatedAt) >= String(prev.updatedAt)) {
          merged.set(p.id, p);
        }
      }

      const result = Array.from(merged.values());
      await env.MADAR_KV.put(bucketKey, JSON.stringify(result));
      return jsonResponse({ projects: result, syncedAt: new Date().toISOString() });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  },
};
