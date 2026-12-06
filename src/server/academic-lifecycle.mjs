import { timingSafeEqual } from 'node:crypto';
import { EVIDENCE_BUCKET } from './evidence-storage.mjs';
import { HttpError, parseJsonBody, sendJson } from './http.mjs';

export async function lifecycleRpc(admin, name, parameters) {
  const { data, error } = await admin.rpc(name, parameters);
  if (!error) return data;
  if (['PGRST202', '42883'].includes(error.code)) throw new HttpError(503, 'The academic lifecycle migration is required.');
  const status = { 42501: 403, P0002: 404, 55000: 409, '23505': 409, '23514': 400, '23502': 400, '22023': 400, '22P02': 400, '22007': 400 }[error.code];
  if (status) throw new HttpError(status, status === 400 ? 'Check the lifecycle settings and try again.' : error.message);
  throw error;
}

function missingStorageObject(error) {
  return ['404', 'not_found', 'nosuchkey'].includes(String(error?.statusCode || error?.code || '').toLowerCase());
}

export async function runEvidenceCleanup(admin) {
  const claimed = await lifecycleRpc(admin, 'evidence_cleanup_claim', { p_limit: 300 });
  const jobs = claimed.length ? await lifecycleRpc(admin, 'evidence_cleanup_authorize', { p_jobs: claimed }) : [];
  const bucket = admin.storage.from(EVIDENCE_BUCKET);
  // A batch removal reduces network calls. PostgreSQL checks Storage metadata
  // individually on completion, even when the response is partial or lost.
  let failure = null;
  if (jobs.length) {
    try {
      const { error } = await bucket.remove(jobs.map(job => job.path));
      if (error && !missingStorageObject(error)) failure = 'Storage removal failed';
    } catch {
      failure = 'Storage response was interrupted';
    }
  }
  // A lost response may still have removed some files. Completion checks each
  // object against current Storage metadata before marking it removed.
  const removed = jobs.length ? await lifecycleRpc(admin, 'evidence_cleanup_finish_batch', { p_jobs: jobs, p_error: failure }) : 0;
  return { claimed: claimed.length, removed, retry: jobs.length - removed, ...(claimed.length !== jobs.length && { protected: claimed.length - jobs.length }) };
}

function schedulerAuthorized(header, secret) {
  if (!secret || typeof header !== 'string') return false;
  const actual = Buffer.from(header), expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function permanentDeletionEnabled(env = process.env) {
  return env.RIZLIFE_PERMANENT_DELETION_ENABLED === 'true';
}

export async function academicLifecycleRequest({ req, res, url, admin, requireUser, portal, env = process.env }) {
  const path = url.pathname;
  if (path === '/api/internal/evidence-cleanup') {
    if (portal !== 'faculty' || env.RIZLIFE_EVIDENCE_CLEANUP_ENABLED !== 'true') throw new HttpError(404, 'Unavailable');
    if (req.method !== 'GET') throw new HttpError(405, 'Method unavailable');
    if (!schedulerAuthorized(req.headers.authorization, env.CRON_SECRET)) throw new HttpError(401, 'Scheduler authorization required');
    sendJson(res, 200, await runEvidenceCleanup(admin));
    return true;
  }
  if (path !== '/api/teacher/lifecycle') return false;
  const actor = await requireUser(req, 'teacher');
  if (req.method === 'GET' && !url.searchParams.has('section')) {
    const cursor = url.searchParams.get('after') || '';
    if (cursor.length > 1024) throw new HttpError(400, 'Invalid inventory cursor');
    const result = await lifecycleRpc(admin, 'evidence_cleanup_inventory', { p_actor: actor.id, p_after: cursor, p_limit: 100 });
    sendJson(res, 200, { ...result, warning: result.totalBytes >= 800_000_000 ? 'critical' : result.totalBytes >= 700_000_000 ? 'watch' : null });
    return true;
  }
  if (!['GET', 'POST'].includes(req.method)) throw new HttpError(405, 'Method unavailable');
  const body = req.method === 'GET' ? { action: 'section', section: url.searchParams.get('section') } : await parseJsonBody(req, 8192);
  const { action, ...data } = body || {};
  if (typeof action !== 'string') throw new HttpError(400, 'Choose a lifecycle action');
  if (action === 'delete_student' && !permanentDeletionEnabled(env)) {
    throw new HttpError(403, 'Permanent account deletion is disabled. Student retirement is available.');
  }
  if (action === 'policy' && data.enabled !== false && data.enabled != null && env.RIZLIFE_EVIDENCE_CLEANUP_ENABLED !== 'true') {
    throw new HttpError(403, 'Automatic evidence cleanup is disabled. Save the policy as a draft.');
  }
  if (action === 'delete_student' && data.confirmation !== 'DELETE STUDENT') throw new HttpError(400, 'Confirm the student account deletion');
  delete data.confirmation;
  const result = await lifecycleRpc(admin, 'lifecycle_manage', { p_actor: actor.id, p_action: action === 'delete_student' ? 'retire_student' : action, p_data: data });
  if (action === 'delete_student' && result.canDeleteAuth) {
    const { error } = result.alreadyDeleted ? {} : await admin.auth.admin.deleteUser(data.student);
    if (error && !missingStorageObject(error)) throw new HttpError(503, 'The account is retired. Authentication deletion can be retried.');
    sendJson(res, 200, { retired: true, deleted: true });
  } else {
    sendJson(res, 200, result);
  }
  return true;
}
