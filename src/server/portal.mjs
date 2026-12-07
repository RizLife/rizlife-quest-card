import { HttpError } from './http.mjs';

const roles = {student:'student', faculty:'teacher'};

export function deploymentPortal(value) {
  const portal = value?.trim().toLowerCase() || 'combined';
  if (!['combined', 'student', 'faculty'].includes(portal)) {
    throw new Error('RIZLIFE_PORTAL must be student, faculty, or combined.');
  }
  return portal;
}

export function requirePortalAccount(portal, profile) {
  // A verified student with no profile can still complete setup.
  if ((portal === 'faculty' && profile?.role !== roles.faculty)
    || (portal === 'student' && profile && profile.role !== roles.student)) {
    const audience = portal === 'faculty' ? 'faculty' : 'student';
    throw new HttpError(401, `Use your ${audience} account to sign in to this portal.`);
  }
}

export function requirePortalRoute(portal, path) {
  const facultyRoute = /^\/api\/(?:teacher(?:\/|$)|admin(?:\/|$)|assistant$)/.test(path);
  const studentRoute = /^\/api\/(?:student|join-codes|auth\/microsoft|invitations)(?:\/|$)/.test(path)
    || /^\/api\/quests\/\d+\/submit$/.test(path);
  if ((portal === 'student' && (facultyRoute || path === '/api/login'))
    || (portal === 'faculty' && studentRoute)
    || (roles[portal] && (path === '/api/register' || path.startsWith('/api/invitations/')))) {
    throw new HttpError(404, 'This route is unavailable in this portal.');
  }
}
