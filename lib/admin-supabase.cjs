class AdminError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

function settings() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new AdminError('ADMIN_NOT_CONFIGURED', 503);
  return { url, key };
}

async function upstream(path, { method = 'GET', body, accessToken } = {}) {
  const { url, key } = settings();
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  else if (path.startsWith('/rest/') && !key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
  let response;
  try {
    response = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  } catch { throw new AdminError('ADMIN_CONNECTION_FAILED', 503); }
  const data = await response.json().catch(() => null);
  return { response, data };
}

async function adminRpc(name, body) {
  const { response, data } = await upstream(`/rest/v1/rpc/${name}`, { method: 'POST', body });
  if (response.ok) return data;
  const errors = { ADMIN_FORBIDDEN: 403, ADMIN_NOTE_CONFLICT: 409, ADMIN_NOTE_REQUIRED: 400, INVALID_REQUEST: 400, INVALID_EMPLOYEE: 400 };
  if (errors[data?.message]) throw new AdminError(data.message, errors[data.message]);
  if (['PGRST202', '42883', '42P01'].includes(data?.code)) throw new AdminError('ADMIN_SETUP_REQUIRED', 503);
  throw new AdminError('ADMIN_DATABASE_ERROR', 503);
}

async function passwordLogin(email, password) {
  const { response, data } = await upstream('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (response.status === 429) throw new AdminError('ADMIN_LOGIN_RATE_LIMITED', 429);
  if (!response.ok || !data?.access_token || !data.user?.id) throw new AdminError('ADMIN_LOGIN_FAILED', 401);
  return data;
}

async function verifiedUser(accessToken) {
  const { response, data } = await upstream('/auth/v1/user', { accessToken });
  if (!response.ok || !/^[a-f0-9-]{36}$/i.test(data?.id || '')) throw new AdminError('ADMIN_LOGIN_REQUIRED', 401);
  return data;
}

module.exports = { AdminError, adminRpc, passwordLogin, verifiedUser };
