const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/admin.js');

test('admin API verifies Supabase identity and allowlist, uses HttpOnly cookies and rejects CSRF or actor spoofing', async () => {
  const env = { ...process.env }, originalFetch = global.fetch;
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', token = 'header.payload.signature-test';
  const headers = { host: 'game.example.com', 'x-forwarded-proto': 'https', origin: 'https://game.example.com', 'content-type': 'application/json' };
  const calls = []; let forbidden = false;
  async function req(method, action, body, custom = {}, query = {}) {
    const response = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await handler({ method, query: { action, ...query }, body, headers: { ...headers, ...custom } }, response);
    return response;
  }
  try {
    process.env.SUPABASE_URL = 'https://project.supabase.co'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'private-service-key';
    process.env.EVENT_SLUG = 'official';
    global.fetch = async (url, options) => {
      const body = options.body ? JSON.parse(options.body) : null; calls.push({ url, options, body });
      if (url.includes('/auth/v1/token')) return { ok: true, status: 200, json: async () => ({ access_token: token, expires_in: 3600, user: { id } }) };
      if (url.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id }) };
      if (url.endsWith('/bh_admin_identity')) return { ok: !forbidden, status: forbidden ? 400 : 200, json: async () => forbidden ? { message: 'ADMIN_FORBIDDEN' } : { name: 'Operator' } };
      return { ok: true, status: 200, json: async () => ({ records: [], saved: true }) };
    };
    assert.equal((await req('GET', 'snapshot')).code, 401); assert.equal(calls.length, 0);
    assert.equal((await req('GET', 'export')).code, 401); assert.equal(calls.length, 0);
    assert.equal((await req('POST', 'login', { email: 'a@example.com', password: 'password' }, { origin: 'https://evil.example' })).code, 403);
    const logged = await req('POST', 'login', { email: 'a@example.com', password: 'password' });
    assert.equal(logged.code, 200); assert.match(logged.headers['Set-Cookie'], /HttpOnly; SameSite=Strict; Path=\/api\/admin; Max-Age=3600; Secure/);
    assert.equal(JSON.stringify(logged.data).includes(token), false); assert.equal(JSON.stringify(logged.data).includes('private-service-key'), false);
    const session = { cookie: `bh_admin=${token}` };
    assert.equal((await req('GET', 'snapshot', undefined, session)).code, 200);
    assert.equal(calls.at(-1).body.p_admin_id, id); assert.equal(calls.at(-1).body.p_slug, 'official');
    assert.equal((await req('GET', 'export', undefined, session, { kind: 'games', after: 'cursor-without-time' })).code, 400);
    assert.equal((await req('GET', 'export', undefined, session, { kind: 'meta' })).code, 200);
    assert.equal(calls.at(-1).body.p_admin_id, id); assert.equal(calls.at(-1).body.p_slug, 'official');
    assert.ok(calls.at(-1).url.endsWith('/bh_admin_export'));
    assert.equal((await req('POST', 'note', { employee: 'A123', status: 'normal', note: 'checked', version: 0, adminId: 'forged' }, session)).code, 400);
    assert.equal((await req('POST', 'note', { employee: 'A123', status: 'normal', note: 'checked', version: 0 }, session)).code, 200);
    assert.equal(calls.at(-1).body.p_admin_id, id);
    forbidden = true;
    assert.equal((await req('GET', 'export', undefined, session)).code, 403);
    assert.equal((await req('GET', 'snapshot', undefined, session)).code, 403);
    assert.equal((await req('POST', 'login', { email: 'a@example.com', password: 'password' })).headers['Set-Cookie'], undefined);
    assert.equal((await req('POST', 'logout', {}, session)).headers['Set-Cookie'].includes('Max-Age=0'), true);
  } finally { global.fetch = originalFetch; for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k]; Object.assign(process.env, env); }
});
