import { HttpError, sendJson } from './http.mjs';

const views = new Set(['overview', 'faculty', 'students', 'classes', 'terms', 'storage', 'audit']);
const privateResponse = { 'cache-control': 'private, no-store' };

export function staffAdministrationEnabled(portal, env = process.env) {
  return portal === 'faculty' && env.RIZLIFE_STAFF_ADMIN_ENABLED === 'true';
}

export async function staffAdministrationAvailable({ admin, portal, user, env }) {
  if (!staffAdministrationEnabled(portal, env) || user?.role !== 'teacher') return false;
  // A missing grant or unavailable Admin migration must not block faculty sign-in.
  try {
    const { data, error } = await admin.rpc('staff_administration_allowed', { p_actor: user.id });
    return !error && data === true;
  } catch {
    return false;
  }
}

export async function staffAdministrationRequest({ req, res, url, admin, requireUser, portal, env }) {
  if (!staffAdministrationEnabled(portal, env)) throw new HttpError(404, 'This workspace is unavailable.');
  const actor = await requireUser(req, 'teacher');
  if (req.method !== 'GET') throw new HttpError(405, 'Administration is read-only.');
  const view = url.pathname.slice('/api/admin/'.length);
  if (view === 'session') {
    const { data, error } = await admin.rpc('staff_administration_allowed', { p_actor: actor.id });
    if (error) throw error;
    if (data !== true) throw new HttpError(403, 'You do not have Administration access.');
    return sendJson(res, 200, { authorized: true }, privateResponse);
  }
  if (!views.has(view)) throw new HttpError(404, 'Administration page not found.');
  const page = url.searchParams.get('page') ?? '1';
  if (!/^[1-9][0-9]{0,3}$/.test(page) || Number(page) > 1000) throw new HttpError(400, 'Invalid page.');
  // Server-side identity is passed only over the service-role connection.
  // The database checks the current grant and active role again for this read.
  const { data, error } = await admin.rpc('staff_administration_read', {
    p_actor: actor.id, p_view: view, p_page: Number(page),
  });
  if (error?.code === '42501') throw new HttpError(403, 'You do not have Administration access.');
  if (['PGRST202', '42883'].includes(error?.code)) throw new HttpError(503, 'Administration data is unavailable.');
  if (error) throw error;
  return sendJson(res, 200, data, privateResponse);
}
