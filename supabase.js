import 'dotenv/config';
import session from 'express-session';

const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
export const enabled = process.env.DB_DRIVER === 'supabase';
export function checkConfig() {
  if (!key || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(process.env.SUPABASE_URL || '')) {
    throw Error('Cần SUPABASE_URL và SUPABASE_SECRET_KEY trong biến môi trường máy chủ.');
  }
}

export async function rpc(op, p = {}, functionName = 'lixi_api') {
  checkConfig();
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  const response = await fetch(new URL('/rest/v1/rpc/' + functionName, process.env.SUPABASE_URL), {
    method: 'POST', headers, body: JSON.stringify({ op, p }), redirect: 'error',
    signal: AbortSignal.timeout(op === 'import' ? 60000 : 15000)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.message || 'Supabase request failed'), {details:data.details, hint:data.hint, code:data.code});
  return data;
}

export class SupabaseStore extends session.Store {
  get(sid, cb) {
    rpc('sessionGet', {sid}).then(data => cb(null, data), cb);
  }
  set(sid, data, cb = () => {}) {
    const expires = data.cookie.expires || new Date(Date.now() + 86400000);
    rpc('sessionSet', {sid, data, expires}).then(() => cb(), cb);
  }
  destroy(sid, cb = () => {}) {
    rpc('sessionDelete', {sid}).then(() => cb(), cb);
  }
}
