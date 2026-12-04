import { HttpError, getBearerToken, getCookies } from './http.mjs';
import { facultyDisplayName } from './faculty-name.mjs';
import { sessionClaims } from './microsoft-auth.mjs';
import { requirePortalAccount } from './portal.mjs';

export function createAuthorizer({ admin, createAuthClient, microsoft, portal }) {
  return async function requireUser(request, requiredRole) {
    const token = getBearerToken(request) || getCookies(request).rizlife_access;
    if (!token) throw new HttpError(401, 'Please sign in.');

    const { data: { user }, error } = await createAuthClient().auth.getUser(token);
    if (error || !user) throw new HttpError(401, 'Your session has expired. Please sign in again.');

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    requirePortalAccount(portal, profile);
    if (microsoft?.enabled || portal === 'faculty') {
      if (profile?.role === 'teacher') {
        if (!sessionClaims(token).amr?.some(({method}) => method === 'password')) throw new HttpError(401, 'Faculty must sign in with their email and password.');
      } else {
        await microsoft.requireInstitutionalSession(user, token);
        if (!profile?.active || !profile.student_number?.trim()) throw new HttpError(409, 'Complete your student account setup before accessing your workspace.');
      }
    }
    if (!profile?.active) throw new HttpError(403, 'This account is not active.');
    if (requiredRole && profile.role !== requiredRole) {
      throw new HttpError(403, 'You do not have permission for this action.');
    }
    return { ...profile, profileName:profile.name, name:facultyDisplayName(profile), email: user.email, token };
  };
}
