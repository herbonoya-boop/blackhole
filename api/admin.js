const { AdminError, adminRpc, passwordLogin, verifiedUser } = require('../lib/admin-supabase.cjs');

function adminToken(req) {
  const token = String(req.headers.cookie || '').match(/(?:^|;\s*)bh_admin=([A-Za-z0-9_.-]{20,3800})(?:;|$)/)?.[1];
  if (!token) throw new AdminError('ADMIN_LOGIN_REQUIRED', 401);
  return token;
}
function cookie(req, token, age) {
  const secure = process.env.VERCEL || req.headers['x-forwarded-proto'] === 'https';
  return `bh_admin=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${age}${secure ? '; Secure' : ''}`;
}
function checkOrigin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (process.env.VERCEL ? 'https' : 'http');
  let valid = false;
  try { valid = new URL(req.headers.origin).origin === `${proto}://${host}`; } catch {}
  if (!valid || !String(req.headers['content-type']).startsWith('application/json')) throw new AdminError('ADMIN_INVALID_ORIGIN', 403);
}
async function readBody(req) {
  let data = req.body;
  if (data === undefined) {
    let text = '';
    for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > 12000) throw new AdminError('INVALID_REQUEST', 400); }
    data = text;
  }
  if (typeof data === 'string') { if (Buffer.byteLength(data) > 12000) throw new AdminError('INVALID_REQUEST', 400); data = JSON.parse(data || '{}'); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Buffer.byteLength(JSON.stringify(data)) > 12000) throw new AdminError('INVALID_REQUEST', 400);
  return data;
}
function fields(body, allowed) {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new AdminError('INVALID_REQUEST', 400);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const action = req.query?.action;
    const slug = process.env.EVENT_SLUG || 'mugung-mujin-2026-official';
    const post = req.method === 'POST';
    if (!['GET', 'POST'].includes(req.method)) throw new AdminError('METHOD_NOT_ALLOWED', 405);
    if ((post && !['login', 'logout', 'note'].includes(action)) || (!post && !['session', 'snapshot', 'detail', 'export'].includes(action))) throw new AdminError('INVALID_REQUEST', 400);
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new AdminError('ADMIN_INVALID_ORIGIN', 403);
    if (post) checkOrigin(req);
    const body = post ? await readBody(req) : {};
    if (action === 'logout') { fields(body, []); res.setHeader('Set-Cookie', cookie(req, '', 0)); return res.status(200).json({ loggedOut: true }); }
    if (action === 'login') {
      fields(body, ['email', 'password']);
      if (typeof body.email !== 'string' || body.email.length > 254 || !body.email.includes('@') || typeof body.password !== 'string' || !body.password.length || body.password.length > 256) throw new AdminError('ADMIN_LOGIN_FAILED', 401);
      const auth = await passwordLogin(body.email.trim(), body.password);
      const user = await verifiedUser(auth.access_token);
      const identity = await adminRpc('bh_admin_identity', { p_admin_id: user.id });
      if (!/^[A-Za-z0-9_.-]{20,3800}$/.test(auth.access_token)) throw new AdminError('ADMIN_LOGIN_FAILED', 401);
      res.setHeader('Set-Cookie', cookie(req, auth.access_token, Math.max(1, Math.min(3600, Number(auth.expires_in) || 3600))));
      return res.status(200).json({ operator: identity.name });
    }
    const user = await verifiedUser(adminToken(req));
    const identity = await adminRpc('bh_admin_identity', { p_admin_id: user.id });
    const params = { p_admin_id: user.id, p_slug: slug };
    if (action === 'session') return res.status(200).json({ operator: identity.name });
    if (action === 'export') {
      const kind = req.query.kind || 'meta', after = req.query.after ?? null, asOf = req.query.asOf ?? null;
      if (!['meta', 'people', 'games'].includes(kind) || (after !== null && (typeof after !== 'string' || after.length > 40 || !asOf)) || (asOf !== null && (typeof asOf !== 'string' || asOf.length > 40 || !Number.isFinite(Date.parse(asOf))))) throw new AdminError('INVALID_REQUEST', 400);
      try { return res.status(200).json(await adminRpc('bh_admin_export', { ...params, p_kind: kind, p_after: after, p_as_of: asOf })); }
      catch (error) { if (error.code === 'ADMIN_SETUP_REQUIRED') throw new AdminError('ADMIN_EXPORT_SETUP_REQUIRED', 503); throw error; }
    }
    if (action === 'snapshot') {
      const mode = req.query.mode || 'top', search = req.query.search || '';
      if (!['top', 'recent', 'notes'].includes(mode) || typeof search !== 'string' || search.length > 40) throw new AdminError('INVALID_REQUEST', 400);
      return res.status(200).json(await adminRpc('bh_admin_snapshot', { ...params, p_mode: mode, p_search: search }));
    }
    if (action === 'detail') {
      const employee = req.query.employee;
      const offset = Number(req.query.offset || 0), asOf = req.query.asOf || null;
      if (typeof employee !== 'string' || !/^[A-Za-z0-9_-]{1,30}$/.test(employee) || !Number.isInteger(offset) || offset < 0 || offset > 100000 || (asOf !== null && (typeof asOf !== 'string' || asOf.length > 40 || !Number.isFinite(Date.parse(asOf))))) throw new AdminError('INVALID_REQUEST', 400);
      return res.status(200).json(await adminRpc('bh_admin_detail', { ...params, p_employee: employee, p_offset: offset, p_as_of: asOf }));
    }
    fields(body, ['employee', 'status', 'note', 'version']);
    if (typeof body.employee !== 'string' || !/^[A-Za-z0-9_-]{1,30}$/.test(body.employee) || !['unreviewed', 'followup', 'normal', 'automation_confirmed', 'withdrawal_confirmed'].includes(body.status) || typeof body.note !== 'string' || body.note.length > 4000 || !Number.isInteger(body.version) || body.version < 0) throw new AdminError('INVALID_REQUEST', 400);
    return res.status(200).json(await adminRpc('bh_admin_save_note', { ...params, p_employee: body.employee, p_status: body.status, p_note: body.note, p_expected_version: body.version }));
  } catch (error) {
    const known = error instanceof AdminError;
    const status = known ? error.status : 400;
    const code = known ? error.code : 'INVALID_REQUEST';
    if (code === 'ADMIN_LOGIN_REQUIRED') res.setHeader('Set-Cookie', cookie(req, '', 0));
    return res.status(status).json({ error: code });
  }
};
