import { createHash, randomBytes } from 'node:crypto';
import { HttpError, getCookies } from './http.mjs';

const prefix = '/api/auth/microsoft';
const verifierCookie = 'rizlife_ms_pkce';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const studentEmail = /^[^@\s]+@student\.apc\.edu\.ph$/i;
const personalTenant = '9188040d-6c67-4c5b-b112-36a304b66dad';

// Call only with a Supabase-issued token after token exchange or getUser().
export function sessionClaims(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  } catch {
    return {};
  }
}

export function institutionalIdentity(user, tenant) {
  if (!uuid.test(tenant) || tenant === personalTenant || !user?.email_confirmed_at) return null;
  const email = user.email?.toLowerCase();
  if (!studentEmail.test(email || '')) return null;
  const identities = user.identities?.filter(({provider}) => provider === 'azure') || [];
  if (identities.length !== 1) return null;
  const identity = identities[0].identity_data;
  const claims = identity?.custom_claims;
  return identity?.iss === `https://login.microsoftonline.com/${tenant}/v2.0`
    && claims?.tid === tenant && uuid.test(claims.oid)
    && [0, '0'].includes(claims.acct) && [true, 'true', '1'].includes(claims.xms_edov)
    && identity.email_verified === true && identity.email?.toLowerCase() === email ? claims : null;
}

export function microsoftAuth({admin, config, createAuthClient, fetchToken = fetch}) {
  const tenant = config.microsoftTenant;
  const enabled = Boolean(tenant);
  const linkRequired = () => new HttpError(401, 'Students must sign in with their official APC Microsoft account.');
  const cookie = (value, age) => `${verifierCookie}=${value}; Path=${prefix}; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(config.appUrl).protocol === 'https:' ? '; Secure' : ''}`;

  function begin(host) {
    if (!uuid.test(tenant) || tenant === personalTenant) return {location:'/?microsoft=unavailable'};
    const appOrigin = new URL(config.appUrl);
    if (host !== appOrigin.host) return {location:new URL(`${prefix}/start`, appOrigin).href};
    const verifier = randomBytes(32).toString('base64url');
    const location = new URL('/auth/v1/authorize', config.supabaseUrl);
    location.search = new URLSearchParams({
      provider:'azure', scopes:'email,profile', prompt:'select_account',
      redirect_to:new URL(`${prefix}/callback`, config.appUrl).href,
      code_challenge:createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method:'s256',
    });
    return {location:location.href, cookies:[cookie(verifier, 600)]};
  }

  async function callback(req, url) {
    const cookies = [cookie('', 0)];
    const code = url.searchParams.get('code');
    const verifier = getCookies(req)[verifierCookie];
    const oauthError = url.searchParams.get('error');
    if (oauthError) {
      const status = oauthError === 'access_denied' && url.searchParams.get('error_code') !== 'server_error' ? 'cancelled' : 'failed';
      return {location:`/?microsoft=${status}`, cookies};
    }
    if (!enabled || !code || code.length > 256 || !/^[\w-]{43}$/.test(verifier || '')) {
      return {location:'/?microsoft=expired', cookies};
    }
    const response = await fetchToken(new URL('/auth/v1/token?grant_type=pkce', config.supabaseUrl), {
      method:'POST', headers:{apikey:config.publicKey, 'content-type':'application/json'},
      body:JSON.stringify({auth_code:code, code_verifier:verifier}), signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const status = response.status === 403 ? 'denied' : response.status >= 500 ? 'failed' : 'expired';
      return {location:`/?microsoft=${status}`, cookies};
    }
    const session = await response.json();
    const {data:{user}, error} = await createAuthClient().auth.getUser(session.access_token);
    const identity = institutionalIdentity(user, tenant);
    const sessionId = sessionClaims(session.access_token).session_id;
    if (error || !identity || !uuid.test(sessionId)) return {location:'/?microsoft=denied', cookies};
    const {data:location, error:recordError} = await admin.rpc('record_student_microsoft_session', {
      p_user:user.id, p_session:sessionId, p_tenant:tenant, p_subject:identity.oid,
    });
    if (recordError) throw recordError;
    if (!location) return {location:'/?microsoft=denied', cookies};
    return {location:location === 'ready' ? '/' : '/student-setup', cookies, session};
  }

  async function requireInstitutionalSession(user, token) {
    const identity = institutionalIdentity(user, tenant);
    const sessionId = sessionClaims(token).session_id;
    if (!identity || !uuid.test(sessionId)) throw linkRequired();
    const {data, error} = await admin.from('student_microsoft_sessions').select('id')
      .eq('id', sessionId).eq('user_id', user.id).eq('tenant_id', tenant).eq('subject_id', identity.oid).maybeSingle();
    if (error) throw error;
    if (!data) throw linkRequired();
    return {identity, sessionId};
  }

  async function setupAccount(req, payload) {
    const token = getCookies(req).rizlife_access;
    if (!enabled || !token) throw linkRequired();
    const {data:{user}, error} = await createAuthClient().auth.getUser(token);
    if (error || !user) throw linkRequired();
    const {identity, sessionId} = await requireInstitutionalSession(user, token);
    const {data, error:setupError} = await admin.rpc('complete_student_microsoft_setup', {
      p_user:user.id, p_session:sessionId, p_tenant:tenant,
      p_name:payload?.name ?? null, p_student_number:payload?.studentNumber ?? null,
      p_code_hash:payload?.codeHash ?? null,
    });
    if (setupError?.code === '23505') throw new HttpError(409, 'That Student ID or school email is already in use. Ask your teacher to verify your enrollment.');
    if (setupError) throw setupError;
    if (data.status === 'invalid_code') throw new HttpError(400, 'Enter a valid class invitation code from your teacher.');
    if (data.status === 'denied') throw new HttpError(403, 'This account cannot be activated. Ask your teacher to verify your enrollment.');
    if (data.status !== 'setup') return data;
    return {...data, email:user.email, firstName:identity.given_name || '', middleName:identity.middle_name || '', lastName:identity.family_name || ''};
  }

  async function revoke(token) {
    const sessionId = sessionClaims(token).session_id;
    if (!uuid.test(sessionId)) return;
    const {error} = await admin.from('student_microsoft_sessions').delete().eq('id',sessionId);
    if (error) throw error;
  }

  return {enabled, begin, callback, requireInstitutionalSession, setupAccount, revoke, clearCookie:() => cookie('', 0)};
}
