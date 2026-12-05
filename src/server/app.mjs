import {evidencePolicy,validateEvidence} from './evidence-policy.mjs';
import {runAssistant} from './assistant.mjs';
import {readLeaderboard,leaderboardSettings,facultyLeaderboardAnswer} from './leaderboard.mjs';
import {attachRankedFrames,facultyAwardsAnswer,scholarRewardsRequest,studentRewardStatus} from './scholar-rewards.mjs';
import {verifyPublicCertificate} from './public-certificate-verification.mjs';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { imageSize } from 'image-size';
import { extname, isAbsolute, join, normalize, relative } from 'node:path';
import { admin, config, createAuthClient } from './config.mjs';
import { allRows, latestAttempts, rowsByIds } from './data.mjs';
import { facultyAccess, listActiveFaculty } from './faculty.mjs';
import { facultyWorkspace } from './workspace.mjs';
import {facultyReviews,studentReviewWorkspace} from './student-reviews.mjs';
import {optionalMetadata,optionalMetadataByIds,latestQuestMetadata} from './workspace-compat.mjs';
import { facultyDisplayName } from './faculty-name.mjs';
import { createAuthorizer } from './auth.mjs';
import { requirePortalAccount, requirePortalRoute } from './portal.mjs';
import { microsoftAuth, sessionClaims } from './microsoft-auth.mjs';
import { HttpError, getCookies, parseJsonBody as parseBody, sendJson as send } from './http.mjs';
import { emailAddress, httpUrl, requiredText as assertText, manualEnrollmentFields, studentProfileFields } from './validation.mjs';

const root = config.publicDirectory;
const access = facultyAccess(admin);
const microsoft = microsoftAuth({ admin, config, createAuthClient });
const requireUser = createAuthorizer({ admin, createAuthClient, microsoft, portal:config.portal });
const authOptions = {portal:config.portal, microsoftStudentSignIn:microsoft.enabled};
const loginAttempts = new Map();
const assistantAttempts = new Map();
const assistantInFlight = new Set();
const evidenceBucket = 'submission-evidence';
const avatarBucket = 'profile-avatars';
const imageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

function matchesImageSignature(buffer, mimeType) {
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if (mimeType === 'image/webp') return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP';
  return false;
}

async function signedAvatarUrl(path) {
  if (!path) return null;
  const { data, error } = await admin.storage.from(avatarBucket).createSignedUrl(path, 3600);
  if (error) throw error;
  return data?.signedUrl || null;
}

async function signedAvatarMap(paths) {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await admin.storage.from(avatarBucket).createSignedUrls(unique, 3600);
  if (error) throw error;
  return new Map(unique.map((path, index) => [path, data[index]?.signedUrl || null]));
}

async function allAuthUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({page, perPage:1000});
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return {data:{users}, error:null};
  }
}

async function reviewRevision(user, sectionIds=null) {
  let query=admin.from('review_events').select('id').order('id',{ascending:false}).limit(1);
  if(user.role==='student')query=query.eq('student_id',user.id);
  else {
    const ids=sectionIds || (await access.sections(user.id)).map(section=>section.id);
    if(!ids.length)return 0;
    query=query.in('section_id',ids);
  }
  const data=await optionalMetadata(query);
  return data[0]?.id || 0;
}

function sessionCookies(session) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return [
    `rizlife_access=${encodeURIComponent(session.access_token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${session.expires_in}${secure}`,
    `rizlife_refresh=${encodeURIComponent(session.refresh_token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}`,
  ];
}

function clearSessionCookies() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return [
    `rizlife_access=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`,
    `rizlife_refresh=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`,
  ];
}

function setSecurityHeaders(response) {
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('x-frame-options', 'DENY');
  response.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('content-security-policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; upgrade-insecure-requests");
  response.setHeader('cross-origin-opener-policy', 'same-origin');
  response.setHeader('cross-origin-resource-policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') response.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
}

function clientAddress(request) {
  const forwarded = String(request.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return String(request.headers['x-real-ip'] || forwarded || request.socket.remoteAddress || 'unknown').slice(0, 100);
}

function enforceSameOrigin(request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method || 'GET')) return;
  const origin = request.headers.origin;
  if (!origin) return;
  const host = String(request.headers['x-forwarded-host'] || request.headers.host || '').split(',')[0].trim().toLowerCase();
  const protocol = String(request.headers['x-forwarded-proto'] || (process.env.NODE_ENV === 'production' ? 'https' : 'http')).split(',')[0].trim().toLowerCase();
  let supplied;
  try { supplied = new URL(origin); } catch { throw new HttpError(403, 'This request origin is not allowed.'); }
  if (!host || supplied.host.toLowerCase() !== host || supplied.protocol !== `${protocol}:`) {
    throw new HttpError(403, 'This request origin is not allowed.');
  }
}

function limitAuthentication(request) {
  const key = clientAddress(request);
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const limit = 10;
  const attempts = (loginAttempts.get(key) || []).filter((time) => now - time < windowMs);
  attempts.push(now);
  loginAttempts.set(key, attempts);
  if (attempts.length > limit) throw new HttpError(429, 'Too many sign-in attempts. Please try again later.');
}

function limitAssistant(userId, paging=false) {
  const now = Date.now();
  const key=paging?`page:${userId}`:userId;
  const attempts = (assistantAttempts.get(key) || []).filter((time) => now - time < 60_000);
  if (attempts.length >= (paging?24:8)) throw new HttpError(429, 'Ask Rizal is receiving too many requests. Please wait a moment and try again.');
  attempts.push(now);
  assistantAttempts.set(key, attempts);
}

async function addEvidenceUrls(rows) {
  const imageRows = rows.filter((row) => row.evidence_type === 'image' && row.evidence && !/^https?:\/\//i.test(row.evidence));
  if (!imageRows.length) return rows;
  const paths = [...new Set(imageRows.map((row) => row.evidence))];
  const { data, error } = await admin.storage.from(evidenceBucket).createSignedUrls(paths, 3600);
  if (error) throw error;
  const urls = new Map(paths.map((path, index) => [path, data[index]?.signedUrl || null]));
  return rows.map((row) => ({
    ...row,
    evidence_url: row.evidence_type === 'image' ? (/^https?:\/\//i.test(row.evidence) ? row.evidence : urls.get(row.evidence) || null) : null,
  }));
}

async function latestSubmissions(studentId=null,allowedQuestIds=null) {
  if(allowedQuestIds&&!allowedQuestIds.length)return [];
  const data = await allRows(() => {
    const query = admin.from('submissions').select('*').order('id', { ascending:false });
    if(allowedQuestIds)query.in('quest_id',allowedQuestIds);
    return studentId ? query.eq('student_id', studentId) : query;
  });
  const seen = new Set();
  const latest = data.filter(row => {
    const key = `${row.student_id}:${row.quest_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const reviewerIds = [...new Set(latest.map(row=>row.reviewed_by).filter(Boolean))];
  const [reviewers,events] = await Promise.all([
    rowsByIds(ids=>admin.from('profiles').select('*').in('id',ids).order('id'),reviewerIds),
    optionalMetadataByIds(ids=>admin.from('review_events').select('submission_id,reviewer_name').in('submission_id',ids).order('submission_id'),latest.map(row=>row.id)),
  ]);
  const names = new Map(reviewers.map(row=>[row.id,facultyDisplayName(row)]));
  const snapshots=new Map(events.map(event=>[Number(event.submission_id),event.reviewer_name]));
  return addEvidenceUrls(latest.map(row=>({...row,reviewer_name:snapshots.get(Number(row.id))||names.get(row.reviewed_by)||null})));
}

async function studentCard(studentId, allowedSectionIds=null) {
  let sectionIds=allowedSectionIds;
  if (!sectionIds) {
    const { data:enrollments, error:enrollmentError } = await admin.from('section_students').select('section_id').eq('student_id',studentId);
    if (enrollmentError) throw enrollmentError;
    sectionIds = enrollments.map(row=>row.section_id);
  }
  if (!sectionIds.length) return [];
  const {data:quests,error:questError}=await admin.from('quests').select('*').in('section_id',sectionIds).eq('active', true).order('section_id').order('quest_slot');
  if (questError) throw questError;
  const submissions=await latestSubmissions(studentId,quests.map(q=>q.id));
  const byQuest = new Map(submissions.map(row => [Number(row.quest_id), row]));
  return quests.map(quest => ({ ...quest, submission:byQuest.get(Number(quest.id)) || null }));
}

function assertQuestSlot(value) {
  const slot = Number(value);
  if (!Number.isInteger(slot) || slot < 1 || slot > 24) {
    throw new HttpError(400, 'Choose a Quest Card slot from 1 to 24.');
  }
  return slot;
}

async function requireOwnedSection(teacherId, sectionId) {
  const id = Number(sectionId);
  if (!id) throw new HttpError(400, 'Select a class first.');
  const { data, error } = await admin.from('sections').select('id,name').eq('id',id).eq('teacher_id',teacherId).eq('active',true).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'Class not found.');
  return data;
}

function normalizeJoinCode(value) {
  const code = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^RZ[A-F0-9]{12}$/.test(code)) throw new HttpError(400, 'Enter a valid class join code.');
  return code;
}

function hashJoinCode(code) {
  return createHash('sha256').update(code).digest('hex');
}

function createJoinCode() {
  const raw = `RZ${randomBytes(6).toString('hex').toUpperCase()}`;
  return `${raw.slice(0, 2)}-${raw.slice(2, 8)}-${raw.slice(8)}`;
}

function studentRegistrationName(body) {
  if (!body.firstName && !body.lastName) return assertText(body.name,'Full name',100);
  const firstName = assertText(body.firstName,'First name',50).replace(/\s+/g,' ');
  const lastName = assertText(body.lastName,'Last name',50).replace(/\s+/g,' ');
  const middleInitial = String(body.middleInitial || '').trim().replace(/\.$/,'').toUpperCase();
  if (middleInitial && !/^\p{L}$/u.test(middleInitial)) throw new HttpError(400,'Middle initial must be one letter.');
  return `${firstName}${middleInitial ? ` ${middleInitial}.` : ''} ${lastName}`;
}

async function readTeacherJoinCode(teacherId,sectionId,verifiedSection=null){
  const section=verifiedSection||await requireOwnedSection(teacherId,sectionId);
  const {data,error}=await admin.from('section_join_codes').select('code,created_at,revoked_at').eq('section_id',section.id)
    .order('revoked_at',{ascending:false,nullsFirst:true}).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(error)throw error;
  const active=Boolean(data&&!data.revoked_at);
  return {active,revoked:Boolean(data?.revoked_at),code:active?data.code||null:null,recoverable:Boolean(active&&data?.code),createdAt:data?.created_at||null,section:{id:section.id,name:section.name}};
}

async function createStoredJoinCode(sectionId, teacherId, replace = true) {
  let useLegacy=false;
  for (let attempt=0;attempt<3;attempt++) {
    const code=createJoinCode();
    const hash=hashJoinCode(normalizeJoinCode(code));
    if(!replace){
      // Creation is idempotent: never revoke an existing code, including a
      // code created by another request after this page loaded.
      const current=await admin.from('section_join_codes').select('code').eq('section_id',sectionId).is('revoked_at',null).maybeSingle();
      if(current.error)throw current.error;
      if(current.data){
        if(!current.data.code)throw new HttpError(409,'An active legacy code already exists. View it to replace it.');
        return {code:current.data.code};
      }
    }
    if(replace&&!useLegacy){
      const {error}=await admin.rpc('replace_owned_class_code',{p_actor:teacherId,p_section:sectionId,p_code:code,p_hash:hash});
      if(!error)return {code};
      if(error.code==='23505'&&attempt<2)continue;
      if(!['PGRST202','42883'].includes(error.code))throw error;
      // Compatibility until the campus migration is installed.
      useLegacy=true;
      const revoked=await admin.from('section_join_codes').update({revoked_at:new Date().toISOString()}).eq('section_id',sectionId).is('revoked_at',null);
      if(revoked.error)throw revoked.error;
    }
    // Keep a far-future value for databases created with the original required
    // expires_at column. Join-code validity is controlled only by revocation.
    const { error }=await admin.from('section_join_codes').insert({section_id:sectionId,code,code_hash:hash,created_by:teacherId,expires_at:'9999-12-31T23:59:59.999Z'});
    if (!error) return {code};
    if (error.code!=='23505' || attempt===2) throw error;
  }
  throw new HttpError(500,'A class invitation code could not be generated.');
}

function validatePassword(value) {
  // Validate presence without changing the credential supplied by a password manager.
  const password = assertText(value,'Password',200);
  if (String(value).length > 200) throw new HttpError(400,'Password is too long.');
  if (password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    throw new HttpError(400,'Use at least 10 characters with an uppercase letter, lowercase letter, and number.');
  }
  return String(value);
}

async function validJoinCode(value) {
  const codeHash = hashJoinCode(normalizeJoinCode(value));
  const { data, error } = await admin.from('section_join_codes').select('section_id').eq('code_hash',codeHash).is('revoked_at',null).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404,'This join code is invalid or has been revoked.');
  const { data:section, error:sectionError } = await admin.from('sections').select('id,name').eq('id',data.section_id).eq('active',true).maybeSingle();
  if (sectionError) throw sectionError;
  if (!section) throw new HttpError(404,'This class is no longer available.');
  return { ...data, section };
}

async function inviteStudentAccount(email, name, sectionIds, studentNumber=null) {
  const uniqueSectionIds = [...new Set(sectionIds.map(Number).filter(Boolean))];
  const {data:sections,error:sectionError}=await admin.from('sections').select('id,name').in('id',uniqueSectionIds).eq('active',true).order('name');
  if (sectionError) throw sectionError;
  if (sections.length!==uniqueSectionIds.length) throw new HttpError(400,'One or more selected sections are not available.');
  const sectionNames=sections.map(section=>section.name);
  const { data:created,error:createError } = await admin.auth.admin.generateLink({type:'invite',email,options:{
    data:{name,role:'student',section_names:sectionNames.join(', ')},redirectTo:`${config.studentAppUrl}/accept-invite`
  }});
  if (createError?.code==='email_exists'||createError?.code==='user_already_exists')
    throw new HttpError(409,'This school email already has an account.');
  if (createError) throw new HttpError(400,createError.message);
function questDescription(value) {
  const text=String(value??'');
  assertText(text,'Instructions',2000);
  if(text.length>2000)throw new HttpError(400,'Instructions are too long.');
  return text;
}

  let profileCreated=false;
  try {
    const { error:profileError } = await admin.from('profiles').insert({id:created.user.id,name,role:'student',student_number:studentNumber||null});
    if (profileError) throw profileError;
    profileCreated=true;
    const enrollments = uniqueSectionIds.map(sectionId=>({section_id:sectionId,student_id:created.user.id}));
    const { error:enrollmentError } = await admin.from('section_students').insert(enrollments);
    if (enrollmentError) throw enrollmentError;
  } catch(error) {
    if(profileCreated)await admin.auth.admin.deleteUser(created.user.id);
    if(error.code==='23505')throw new HttpError(409,'This student ID or school email is already in use.');
    throw error;
  }
  const actionLink=created.properties?.action_link;
  if(!actionLink)throw new HttpError(500,'The secure invitation link could not be generated.');
  return {...created.user,invitationUrl:`${config.studentAppUrl}/accept-invite?confirmation_url=${encodeURIComponent(actionLink)}`,sectionNames};
}

async function handleApi(req, res, url) {
  const path = url.pathname;
  enforceSameOrigin(req);
  requirePortalRoute(config.portal, path);
  if(path==='/api/certificates/public-verify'&&config.portal!=='student')return verifyPublicCertificate({req,res,admin});
  if(['/api/student/rewards','/api/student/rewards/help','/api/teacher/certificates','/api/teacher/rewards-catalog'].includes(path)||/^\/api\/certificates\/[0-9a-f-]{36}(?:\/verify)?$/i.test(path))
    return scholarRewardsRequest({req,res,url,path,admin,requireUser,config});

  if (req.method === 'GET' && path === '/api/auth/options') {
    return send(res, 200, authOptions);
  }

  if (req.method === 'GET' && path === '/api/auth/microsoft/start') {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const {location, cookies} = microsoft.begin(host);
    res.writeHead(303, {location, 'cache-control':'no-store', ...(cookies ? {'set-cookie':cookies} : {})});
    return res.end();
  }

  if (req.method === 'GET' && path === '/api/auth/microsoft/callback') {
    let result;
    try {
      result = await microsoft.callback(req, url);
    } catch (error) {
      console.error('Microsoft sign-in could not complete', error.code || error.name || 'Unknown error');
      result = {location:'/?microsoft=failed', cookies:[microsoft.clearCookie()]};
    }
    const cookies = [...result.cookies, ...(result.session ? sessionCookies(result.session) : [])];
    res.writeHead(303, {location:result.location, 'set-cookie':cookies, 'cache-control':'no-store', 'referrer-policy':'no-referrer'});
    return res.end();
  }

  if (['GET', 'POST'].includes(req.method) && path === '/api/auth/microsoft/setup') {
    let payload;
    if (req.method === 'POST') {
      limitAuthentication(req);
      const body = await parseBody(req);
      payload = {...studentProfileFields(body), codeHash:body.code ? hashJoinCode(normalizeJoinCode(body.code)) : null};
    }
    return send(res, 200, await microsoft.setupAccount(req, payload));
  }

  if (req.method === 'POST' && path === '/api/register') {
    if (microsoft.enabled) throw new HttpError(403, 'Continue with Microsoft to create your student account.');
    limitAuthentication(req);
    const body = await parseBody(req);
    const name = studentRegistrationName(body);
    const email = emailAddress(body.email,'APC student email');
    if (!email.endsWith('@student.apc.edu.ph')) throw new HttpError(400,'Use your official @student.apc.edu.ph email address.');
    const studentNumber = assertText(body.studentNumber,'Student ID',100);
    const password = validatePassword(body.password);
    const joinCode = await validJoinCode(body.code);
    const [{ data:users, error:userError }, { data:matchingNumber, error:numberError }] = await Promise.all([
      allAuthUsers(),
      admin.from('profiles').select('id').ilike('student_number',studentNumber).maybeSingle()
    ]);
    if (userError || numberError) throw userError || numberError;
    if (users.users.some(user=>user.email?.toLowerCase()===email) || matchingNumber) throw new HttpError(409,'An account already exists for this email or Student ID. Sign in or ask your teacher for help.');
    const { data:created, error:createError } = await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{registration_method:'teacher_approval'}});
    if (createError || !created.user) throw new HttpError(400,createError?.message||'The account could not be created.');
    try {
      const { error:profileError } = await admin.from('profiles').insert({id:created.user.id,name,student_number:studentNumber,role:'student',active:false});
      if (profileError) throw profileError;
      const { error:requestError } = await admin.from('pending_student_requests').insert({section_id:joinCode.section.id,student_id:created.user.id,name,email,student_number:studentNumber});
      if (requestError) throw requestError;
    } catch(error) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw error;
    }
    return send(res,201,{pending:true,sectionName:joinCode.section.name});
  }

  if (req.method === 'POST' && path === '/api/login') {
    limitAuthentication(req);
    const body = await parseBody(req);
    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email:String(body.email || '').trim(), password:String(body.password || '')
    });
    if (error || !data.session) throw new HttpError(401, 'Invalid email or password.');
    const { data:profile } = await admin.from('profiles').select('*').eq('id',data.user.id).single();
    if ((microsoft.enabled || config.portal === 'faculty') && profile?.role !== 'teacher') {
      await createAuthClient().auth.admin.signOut(data.session.access_token, 'local');
      requirePortalAccount(config.portal, profile);
      throw new HttpError(403, 'Students must sign in with their official APC Microsoft account.');
    }
    if (!profile?.active) {
      const { data:request } = await admin.from('pending_student_requests').select('status').eq('student_id',data.user.id).maybeSingle();
      if (request?.status==='pending') throw new HttpError(403,'Your account is waiting for teacher approval.');
      if (request?.status==='rejected') throw new HttpError(403,'Your registration was not approved. Ask your teacher to verify your details.');
      throw new HttpError(403, 'This account is not active.');
    }
    return send(res, 200, {
      user:{ id:profile.id, name:facultyDisplayName(profile), email:data.user.email, role:profile.role, avatarUrl:await signedAvatarUrl(profile.avatar_path) }
    }, { 'set-cookie': sessionCookies(data.session) });
  }

  if (req.method === 'POST' && path === '/api/invitations/session') {
    if (microsoft.enabled) throw new HttpError(403, 'Continue with Microsoft to access your class invitation.');
    limitAuthentication(req);
    const body = await parseBody(req);
    const accessToken = assertText(body.accessToken,'Invitation access token',10000);
    const refreshToken = assertText(body.refreshToken,'Invitation refresh token',10000);
    const client = createAuthClient();
    const { data, error } = await client.auth.setSession({ access_token:accessToken, refresh_token:refreshToken });
    if (error || !data.session || !data.user) throw new HttpError(401,'This invitation is invalid or has expired. Ask your teacher to send a new invitation.');
    const { data:profile } = await admin.from('profiles').select('*').eq('id',data.user.id).eq('role','student').maybeSingle();
    if (!profile?.active) throw new HttpError(403,'This student invitation is not active.');
    const {data:enrollments,error:enrollmentError}=await admin.from('section_students').select('section_id,sections!inner(name,active)').eq('student_id',data.user.id).eq('sections.active',true);
    if (enrollmentError) throw enrollmentError;
    if (!enrollments.length) throw new HttpError(403,'This invitation is not linked to an active section. Ask your teacher to send a new invitation.');
    const sectionNames=enrollments.map(row=>row.sections?.name).filter(Boolean);
    return send(res,200,{user:{id:profile.id,name:profile.name,email:data.user.email,role:profile.role,sectionNames,avatarUrl:await signedAvatarUrl(profile.avatar_path)}},{'set-cookie':sessionCookies(data.session)});
  }

  if (req.method === 'POST' && path === '/api/invitations/password') {
    if (microsoft.enabled) throw new HttpError(403, 'Student accounts use Microsoft sign-in.');
    const student = await requireUser(req,'student');
    const body = await parseBody(req);
    const password = validatePassword(body.password);
    const { error } = await admin.auth.admin.updateUserById(student.id,{password});
    if (error) throw new HttpError(400,error.message);
    return send(res,200,{ok:true});
  }

  if (req.method === 'POST' && path === '/api/refresh') {
    const body = await parseBody(req);
    const refreshToken = String(body.refreshToken || getCookies(req).rizlife_refresh || '');
    const { data, error } = await createAuthClient().auth.refreshSession({ refresh_token:refreshToken });
    if (error || !data.session) throw new HttpError(401, 'Please sign in again.');
    if (microsoft.enabled || config.portal === 'faculty') {
      const { data:profile, error:profileError } = await admin.from('profiles').select('role,active').eq('id',data.user.id).maybeSingle();
      if (profileError) throw profileError;
      requirePortalAccount(config.portal, profile);
      if (profile?.role === 'teacher') {
        if (!profile.active || !sessionClaims(data.session.access_token).amr?.some(({method}) => method === 'password')) throw new HttpError(401, 'Please sign in again.');
      } else {
        await microsoft.requireInstitutionalSession(data.user, data.session.access_token);
      }
    }
    return send(res, 200, { ok: true }, { 'set-cookie': sessionCookies(data.session) });
  }

  if (req.method === 'POST' && path === '/api/logout') {
    if (microsoft.enabled || config.portal === 'faculty') {
      const cookies = getCookies(req);
      const client = createAuthClient();
      let accessToken = cookies.rizlife_access;
      const verified = async token => token ? (await client.auth.getUser(token)).data.user : null;
      let user = await verified(accessToken);
      if (!user && cookies.rizlife_refresh) {
        const {data} = await client.auth.refreshSession({refresh_token:cookies.rizlife_refresh});
        accessToken = data.session?.access_token;
        user = await verified(accessToken);
      }
      const faculty = Boolean(sessionClaims(accessToken).amr?.some(({method}) => method === 'password'));
      if (user && (config.portal === 'combined' || faculty === (config.portal === 'faculty'))) {
        if (!faculty) await microsoft.revoke(accessToken);
        const {error} = await admin.auth.admin.signOut(accessToken, faculty && config.portal === 'combined' ? 'global' : 'local');
        if (error && error.status !== 401 && error.status !== 404) throw error;
      }
      return send(res, 200, {ok:true}, {'set-cookie':clearSessionCookies()});
    }
    const token = requireUser(req).catch(() => null);
    const body = await parseBody(req);
    const user = await token;
    const refreshToken = String(body.refreshToken || getCookies(req).rizlife_refresh || '');
    if (user && refreshToken) {
      const client = createAuthClient();
      await client.auth.setSession({ access_token: user.token, refresh_token: refreshToken });
      await client.auth.signOut({ scope: 'global' });
    }
    return send(res, 200, { ok: true }, { 'set-cookie': clearSessionCookies() });
  }

  if (req.method === 'GET' && path === '/api/me') {
    let user;
    try {
      user = await requireUser(req);
    } catch (error) {
      if (error.status !== 401) throw error;
      return send(res, 401, {
        error:error.message,
        ...authOptions,
        sessionRefreshAvailable:Boolean(getCookies(req).rizlife_refresh),
      });
    }
    return send(res, 200, { ...authOptions, user:{ id:user.id, name:user.name, email:user.email, role:user.role, avatarUrl:await signedAvatarUrl(user.avatar_path) } });
  }

  if (req.method === 'GET' && path === '/api/profile') {
    const user = await requireUser(req);
    return send(res, 200, { profile:{ name:user.profileName||user.name, displayName:user.name, email:user.email, role:user.role, studentNumber:user.role === 'student' ? user.student_number || '' : null, avatarUrl:await signedAvatarUrl(user.avatar_path) } });
  }

  if (req.method === 'PATCH' && path === '/api/profile') {
    const user = await requireUser(req);
    if (user.role !== 'teacher') throw new HttpError(403, 'Student names can only be corrected by a teacher.');
    const body = await parseBody(req);
    const name = assertText(body.name, 'Display name', 100);
    const { error } = await admin.from('profiles').update({ name }).eq('id', user.id).eq('role', 'teacher');
    if (error) throw error;
    return send(res, 200, { profile:{ name, displayName:facultyDisplayName({...user,name}), email:user.email, role:user.role, studentNumber:null, avatarUrl:await signedAvatarUrl(user.avatar_path) } });
  }

  if (req.method === 'POST' && path === '/api/profile/avatar') {
    const user = await requireUser(req);
    const body = await parseBody(req);
    const image = body.image || {};
    const mimeType = String(image.type || '').toLowerCase();
    const extension = imageTypes.get(mimeType);
    if (!extension) throw new HttpError(400, 'Upload a JPG, PNG, or WebP profile picture.');
    const encoded = String(image.data || '').replace(/^data:[^;]+;base64,/, '');
    let buffer;
    try { buffer = Buffer.from(encoded, 'base64'); } catch { throw new HttpError(400, 'The profile picture could not be read.'); }
    if (!buffer.length || buffer.length > 2 * 1024 * 1024) throw new HttpError(400, 'The profile picture must be 2 MB or smaller.');
    if (!matchesImageSignature(buffer, mimeType)) throw new HttpError(400, 'The uploaded file does not match its image type.');

    const newPath = `${user.id}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage.from(avatarBucket).upload(newPath, buffer, { contentType:mimeType, upsert:false });
    if (uploadError) throw new HttpError(500, 'The profile picture upload failed. Please try again.');

    const { error: updateError } = await admin.from('profiles').update({ avatar_path:newPath }).eq('id', user.id);
    if (updateError) {
      await admin.storage.from(avatarBucket).remove([newPath]);
      throw updateError;
    }
    if (user.avatar_path) await admin.storage.from(avatarBucket).remove([user.avatar_path]);
    return send(res, 200, { avatarUrl:await signedAvatarUrl(newPath) });
  }

  if (req.method === 'DELETE' && path === '/api/profile/avatar') {
    const user = await requireUser(req);
    if (!user.avatar_path) return send(res, 200, { avatarUrl:null });
    const { error:updateError } = await admin.from('profiles').update({ avatar_path:null }).eq('id', user.id);
    if (updateError) throw updateError;
    const { error:removeError } = await admin.storage.from(avatarBucket).remove([user.avatar_path]);
    if (removeError) {
      await admin.from('profiles').update({ avatar_path:user.avatar_path }).eq('id', user.id);
      throw new HttpError(500, 'The profile picture could not be removed. Please try again.');
    }
    return send(res, 200, { avatarUrl:null });
  }

  if (req.method === 'GET' && path === '/api/student/card') {
    const user = await requireUser(req, 'student');
    const [quests, rewards] = await Promise.all([studentCard(user.id),studentRewardStatus(admin,user)]);
    return send(res, 200, { quests, reviewRevision:rewards?.revision??await reviewRevision(user),awardPending:rewards?.awardPending??false });
  }

  if (req.method === 'GET' && path === '/api/review-revision') {
    const user=await requireUser(req);
    return send(res,200,{revision:await reviewRevision(user)});
  }

  if (req.method === 'GET' && path === '/api/student/classes') {
    const user = await requireUser(req, 'student');
    const { data:ownEnrollments, error:ownEnrollmentError } = await admin.from('section_students').select('section_id').eq('student_id', user.id);
    if (ownEnrollmentError) throw ownEnrollmentError;
    const sectionIds = ownEnrollments.map(row => row.section_id);
    if (!sectionIds.length) return send(res, 200, { classes:[] });

    const [{ data:sections, error:sectionError }, { data:enrollments, error:enrollmentError }, { data:quests, error:questError }] = await Promise.all([
      admin.from('sections').select('id,name,teacher_id').in('id',sectionIds).eq('active',true).order('name'),
      admin.from('section_students').select('section_id,student_id').in('section_id',sectionIds),
      admin.from('quests').select('id,section_id').in('section_id',sectionIds).eq('active',true).order('id'),
    ]);
    if (sectionError || enrollmentError || questError) throw sectionError || enrollmentError || questError;

    const activeSectionIds = new Set(sections.map(section => Number(section.id)));
    const studentIds = [...new Set(enrollments.filter(row => activeSectionIds.has(Number(row.section_id))).map(row => row.student_id))];
    const teacherIds = [...new Set(sections.map(section => section.teacher_id))];
    const questIds = quests.filter(quest => activeSectionIds.has(Number(quest.section_id))).map(quest => quest.id);
    const [{ data:students, error:studentError }, { data:teachers, error:teacherError }, submissionRows] = await Promise.all([
      studentIds.length ? admin.from('profiles').select('id,name,avatar_path').in('id',studentIds).eq('role','student').eq('active',true).order('name') : Promise.resolve({data:[],error:null}),
      teacherIds.length ? admin.from('profiles').select('*').in('id',teacherIds).eq('role','teacher').eq('active',true) : Promise.resolve({data:[],error:null}),
      questIds.length ? latestQuestMetadata(admin,questIds,[user.id]) : [],
    ]);
    if (studentError || teacherError) throw studentError || teacherError;

    const verifiedQuests = new Set(submissionRows.filter(row => row.status === 'verified').map(row => Number(row.quest_id)));

    const studentMap = new Map(students.map(student => [student.id, student]));
    const teacherMap = new Map(teachers.map(teacher => [teacher.id, facultyDisplayName(teacher)]));
    const avatarUrls = await signedAvatarMap(students.map(student => student.avatar_path));
    const classes = sections.map(section => {
      const classQuestIds = quests.filter(quest => Number(quest.section_id)===Number(section.id)).map(quest => Number(quest.id));
      const verified = classQuestIds.filter(questId => verifiedQuests.has(questId)).length;
      const classmates = enrollments
        .filter(row => Number(row.section_id)===Number(section.id))
        .map(row => studentMap.get(row.student_id))
        .filter(Boolean)
        .map(student => ({
          name:student.name,
          avatarUrl:student.avatar_path ? avatarUrls.get(student.avatar_path) || null : null,
          isCurrentUser:student.id===user.id,
        }))
        .sort((a,b) => a.name.localeCompare(b.name));
      return {
        id:section.id,
        name:section.name,
        teacherName:teacherMap.get(section.teacher_id) || 'Teacher',
        questCount:classQuestIds.length,
        classmateCount:classmates.length,
        myProgress:{ verified, total:classQuestIds.length, percent:classQuestIds.length ? Math.round(verified/classQuestIds.length*100) : 0 },
        classmates,
      };
    });
    return send(res, 200, { classes });
  }

  const submitMatch = path.match(/^\/api\/quests\/(\d+)\/submit$/);
  if (req.method === 'POST' && submitMatch) {
    const user = await requireUser(req, 'student');
    const questId = Number(submitMatch[1]);
    const { data:quest } = await admin.from('quests').select('*').eq('id',questId).eq('active',true).maybeSingle();
    if (!quest) throw new HttpError(404, 'Task not found.');
    const { data:enrollment } = await admin.from('section_students').select('student_id').eq('section_id',quest.section_id).eq('student_id',user.id).maybeSingle();
    if (!enrollment) throw new HttpError(403, 'You are not enrolled in this task’s class.');
    const {data:current,error:currentError}=await admin.from('submissions').select('id,status,evidence,evidence_type').eq('student_id',user.id).eq('quest_id',questId).order('id',{ascending:false}).limit(1).maybeSingle();if(currentError)throw currentError;
    if (current && current.status !== 'rejected') throw new HttpError(409, 'This task already has an active submission.');
    const body = await parseBody(req);
    validateEvidence(quest.evidence_policy,body);
    const evidenceType = String(body.type || '');
    if (!['link','text','image'].includes(evidenceType)) throw new HttpError(400, 'Choose a valid evidence type.');
    let evidence;
    let uploadedPath = null;
    if (evidenceType === 'image') {
      const image = body.image || {};
      const mimeType = String(image.type || '').toLowerCase();
      const extension = imageTypes.get(mimeType);
      if (!extension) throw new HttpError(400, 'Upload a JPG, PNG, or WebP image.');
      const encoded = String(image.data || '').replace(/^data:[^;]+;base64,/, '');
      let buffer;
      try { buffer = Buffer.from(encoded, 'base64'); } catch { throw new HttpError(400, 'The image could not be read.'); }
      if (!buffer.length || buffer.length > 600 * 1024) throw new HttpError(400, 'Image evidence must be 600 KB or smaller after compression.');
      if (!matchesImageSignature(buffer, mimeType)) throw new HttpError(400, 'The uploaded file does not match its image type.');
      let dimensions;
      try { dimensions=imageSize(buffer); } catch { throw new HttpError(400,'The image could not be read.'); }
      if(!dimensions.width||!dimensions.height||Math.max(dimensions.width,dimensions.height)>1800)
        throw new HttpError(400,'Image evidence must fit within 1800 pixels on each side.');
      const digest=createHash('sha256').update(buffer).digest('hex');
      const suffix=`-${digest}.${extension}`;
      if(current?.evidence_type==='image'&&current.evidence?.startsWith(`${user.id}/${questId}/`)&&current.evidence.endsWith(suffix)){
        evidence=current.evidence;
      }else{
        uploadedPath = `${user.id}/${questId}/${randomUUID()}${suffix}`;
        const {error:uploadError}=await admin.storage.from(evidenceBucket).upload(uploadedPath,buffer,{contentType:mimeType,upsert:false});
        if(uploadError)throw new HttpError(500,'The image upload failed. Please try again.');
        evidence=uploadedPath;
      }
    } else {
      evidence = assertText(body.evidence, 'Evidence');
      if (evidenceType === 'link') httpUrl(evidence);
    }
    const { data:submission, error } = await admin.from('submissions').insert({ student_id:user.id, quest_id:questId, evidence_type:evidenceType, evidence, ...(body.proofLink?{proof_link:httpUrl(body.proofLink)}:{}) }).select('*').single();
    if (error) {
      if (uploadedPath) await admin.storage.from(evidenceBucket).remove([uploadedPath]);
      if (error.code === '23505') throw new HttpError(409, 'This quest already has pending or completed work. Refresh your Quest Card.');
      throw error;
    }
    let savedSubmission = submission;
    if (evidenceType === 'image') {
      try { [savedSubmission] = await addEvidenceUrls([submission]); }
      catch { savedSubmission = { ...submission, evidence_url:null }; }
    }
    return send(res, 201, { ok:true, submission:savedSubmission });
  }

  if (req.method === 'GET' && path === '/api/teacher/sections') {
    const teacher = await requireUser(req, 'teacher');
    return send(res,200,await facultyWorkspace(admin,teacher.id,new URLSearchParams(),'sections'));
  }

  if (req.method === 'GET' && path === '/api/teacher/faculty') {
    const teacher = await requireUser(req, 'teacher');
    return send(res,200,{faculty:await listActiveFaculty(admin,teacher.id)});
  }

  if (req.method === 'GET' && path === '/api/teacher/review-notifications') {
    const teacher = await requireUser(req,'teacher');
    const {data,error} = await admin.from('faculty_notifications').select('id,read_at,created_at,event:review_events(*)').eq('recipient_id',teacher.id).order('id',{ascending:false}).limit(50);
    if (error) throw error;
    return send(res,200,{notifications:data});
  }
  if (req.method === 'POST' && path === '/api/teacher/review-notifications/read') {
    const teacher = await requireUser(req,'teacher'), body = await parseBody(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    if (!ids.length || ids.length>50 || ids.some(id=>!Number.isSafeInteger(id)||id<1)) throw new HttpError(400,'Choose up to 50 notifications.');
    const {error} = await admin.from('faculty_notifications').update({read_at:new Date().toISOString()}).eq('recipient_id',teacher.id).in('id',ids);
    if (error) throw error;
    return send(res,200,{ok:true});
  }

  if (req.method === 'POST' && path === '/api/teacher/sections') {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const name = assertText(body.name,'Class name',50);
    const { data,error } = await admin.from('sections').insert({teacher_id:teacher.id,name,academic_term:String(body.academicTerm||'').trim().slice(0,100)}).select('*').single();
    if (error?.code==='23505') throw new HttpError(409,'You already have a class with this name in the selected term.');
    if (error) throw error;
    return send(res,201,data);
  }

  const sectionMatch = path.match(/^\/api\/teacher\/sections\/(\d+)$/);
  if (req.method === 'PATCH' && sectionMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,sectionMatch[1]);
    const body = await parseBody(req);
    const name = assertText(body.name,'Class name',50);
    const { data,error } = await admin.from('sections').update({name,...(body.academicTerm!==undefined?{academic_term:String(body.academicTerm||'').trim().slice(0,100)}:{})}).eq('id',section.id).eq('teacher_id',teacher.id).select('*').single();
    if (error?.code==='23505') throw new HttpError(409,'You already have a class with this name in the selected term.');
    if (error) throw error;
    return send(res,200,data);
  }

  if (req.method === 'DELETE' && sectionMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,sectionMatch[1]);
    const body=await parseBody(req);
    if(body.confirmation!=='CONFIRM')throw new HttpError(400,'Type CONFIRM to delete this class.');
    const {data:paths,error}=await admin.rpc('delete_owned_class',{p_actor:teacher.id,p_section:section.id});
    if(error?.code==='55000')throw new HttpError(409,'Resolve pending registrations before deleting this class.');
    if(error?.code==='P0002')throw new HttpError(404,'Class not found.');
    if(error?.code==='42501')throw new HttpError(403,'Active faculty access is required.');
    if(['PGRST202','42883'].includes(error?.code))throw new HttpError(503,'Class deletion requires the latest RizLife database migration.');
    if (error) throw error;
    let cleanupPending=false;
    for(let offset=0;offset<paths.length;offset+=100){
      try{
        const result=await admin.storage.from(evidenceBucket).remove(paths.slice(offset,offset+100));
        cleanupPending ||= Boolean(result.error);
      }catch{cleanupPending=true;}
    }
    return send(res,200,{ok:true,cleanupPending});
  }

  const teacherJoinCodeMatch = path.match(/^\/api\/teacher\/sections\/(\d+)\/join-code$/);
  if (teacherJoinCodeMatch) {
    const teacher = await requireUser(req, 'teacher');
    const section = await requireOwnedSection(teacher.id, teacherJoinCodeMatch[1]);
    if (req.method === 'GET') return send(res,200,await readTeacherJoinCode(teacher.id,section.id,section));
    if (req.method === 'POST') {
      const body=await parseBody(req);
      if(body.replace!==undefined&&typeof body.replace!=='boolean')throw new HttpError(400,'Invalid invitation code action.');
      const {code}=await createStoredJoinCode(section.id,teacher.id,body.replace===true);
      return send(res,201,{code,sectionName:section.name});
    }
    if (req.method === 'DELETE') {
      const { error } = await admin.from('section_join_codes').update({revoked_at:new Date().toISOString()}).eq('section_id',section.id).is('revoked_at',null);
      if (error) throw error;
      return send(res,200,{ok:true});
    }
  }

  const registrationRequestMatch = path.match(/^\/api\/teacher\/sections\/(\d+)\/registration-requests\/(\d+)$/);
  if (req.method === 'PATCH' && registrationRequestMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,registrationRequestMatch[1]);
    const requestId = Number(registrationRequestMatch[2]), body=await parseBody(req), decision=String(body.decision||'');
    if (!['approved','rejected'].includes(decision)) throw new HttpError(400,'Choose approve or reject.');
    const { data:request, error:requestError } = await admin.from('pending_student_requests').select('id,student_id,status').eq('id',requestId).eq('section_id',section.id).maybeSingle();
    if (requestError) throw requestError;
    if (!request || request.status!=='pending') throw new HttpError(404,'This registration request is no longer pending.');
    const reviewed={status:decision,reviewed_by:teacher.id,reviewed_at:new Date().toISOString()};
    if (decision==='rejected') {
      const { error } = await admin.auth.admin.deleteUser(request.student_id);
      if (error) throw error;
      return send(res,200,{ok:true,status:decision});
    }
    const { error:enrollmentError } = await admin.from('section_students').insert({section_id:section.id,student_id:request.student_id});
    if (enrollmentError && enrollmentError.code!=='23505') throw enrollmentError;
    const { error:profileError } = await admin.from('profiles').update({active:true}).eq('id',request.student_id).eq('role','student');
    if (profileError) {
      if (!enrollmentError) await admin.from('section_students').delete().eq('section_id',section.id).eq('student_id',request.student_id);
      throw profileError;
    }
    const { error:updateError } = await admin.from('pending_student_requests').update(reviewed).eq('id',request.id).eq('status','pending');
    if (updateError) {
      await admin.from('profiles').update({active:false}).eq('id',request.student_id);
      if (!enrollmentError) await admin.from('section_students').delete().eq('section_id',section.id).eq('student_id',request.student_id);
      throw updateError;
    }
    return send(res,200,{ok:true,status:decision});
  }

  if (req.method === 'POST' && path === '/api/join-codes/redeem') {
    const student = await requireUser(req, 'student');
    const body = await parseBody(req);
    const joinCode = await validJoinCode(body.code), section=joinCode.section;
    const { error:enrollmentError } = await admin.from('section_students').insert({section_id:section.id,student_id:student.id});
    if (enrollmentError?.code==='23505') throw new HttpError(409,'You are already enrolled in this class.');
    if (enrollmentError) throw enrollmentError;
    return send(res,201,{section:{id:section.id,name:section.name}});
  }

  const sectionStudentMatch = path.match(/^\/api\/teacher\/sections\/(\d+)\/students$/);
  if (req.method === 'POST' && sectionStudentMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,sectionStudentMatch[1]);
    const body = await parseBody(req);
    const {email,name,studentNumber}=manualEnrollmentFields(body);
    const idPattern=studentNumber.replace(/[\\%_]/g,'\\$&');
    const [{data:users,error:listError},matchingNumbers]=await Promise.all([
      allAuthUsers(),
      allRows(()=>admin.from('profiles').select('id,student_number').ilike('student_number',idPattern).order('id'))
    ]);
    if (listError) throw listError;
    const existing = users.users.find(user=>user.email?.toLowerCase()===email);
    if(matchingNumbers.some(profile=>profile.id!==existing?.id&&profile.student_number.toLowerCase()===studentNumber.toLowerCase()))
      throw new HttpError(409,'This student ID is already assigned to another account.');
    if (existing) {
      const { data:profile,error:profileError } = await admin.from('profiles').select('id,name,role,active,student_number').eq('id',existing.id).maybeSingle();
      if(profileError)throw profileError;
      if (!profile || profile.role !== 'student' || !profile.active) throw new HttpError(409,'This email already belongs to another account.');
      if (profile.student_number && studentNumber.toLowerCase() !== profile.student_number.toLowerCase()) throw new HttpError(409,'The student ID does not match the existing account.');
      const {data:membership,error:membershipError}=await admin.from('section_students').select('student_id').eq('section_id',section.id).eq('student_id',existing.id).maybeSingle();
      if(membershipError)throw membershipError;
      if(membership)throw new HttpError(409,'This student is already enrolled in the class.');
      let invitationUrl;
      if (!existing.email_confirmed_at) {
        const {data:invited,error:inviteError}=await admin.auth.admin.generateLink({type:'invite',email,options:{redirectTo:`${config.studentAppUrl}/accept-invite`}});
        if(inviteError||invited?.user?.id!==existing.id||!invited?.properties?.action_link)
          throw new HttpError(409,'This student already has an invitation. Have them accept it before enrolling them in another class.');
        invitationUrl=`${config.studentAppUrl}/accept-invite?confirmation_url=${encodeURIComponent(invited.properties.action_link)}`;
      }
      if (!profile.student_number) {
        const update=admin.from('profiles').update({student_number:studentNumber}).eq('id',profile.id);
        const {data:updated,error:updateError}=await (profile.student_number===null?update.is('student_number',null):update.eq('student_number','')).select('id').maybeSingle();
        if(updateError?.code==='23505'||(!updateError&&!updated))throw new HttpError(409,'The student ID was updated or is already in use. Check it and try again.');
        if (updateError) throw updateError;
      }
      const { error:enrollmentError } = await admin.from('section_students').insert({section_id:section.id,student_id:existing.id});
      if (enrollmentError?.code==='23505') throw new HttpError(409,'This student is already enrolled in the class.');
      if (enrollmentError) throw enrollmentError;
      return send(res,201,{id:existing.id,name:profile.name,email,invitationPrepared:Boolean(invitationUrl),invitationUrl,sectionName:section.name,existing:true});
    }
    const invited = await inviteStudentAccount(email,name,[section.id],studentNumber);
    return send(res,201,{id:invited.id,name,email,invitationPrepared:true,invitationUrl:invited.invitationUrl,sectionName:section.name,existing:false});
  }

  const invitationMatch = path.match(/^\/api\/teacher\/sections\/(\d+)\/students\/([0-9a-f-]+)\/invitation$/i);
  if (req.method === 'POST' && invitationMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,invitationMatch[1]);
    const studentId = invitationMatch[2];
    const [{ data:membership }, { data:profile }, authResult] = await Promise.all([
      admin.from('section_students').select('student_id').eq('section_id',section.id).eq('student_id',studentId).maybeSingle(),
      admin.from('profiles').select('id,name,role,active').eq('id',studentId).maybeSingle(),
      admin.auth.admin.getUserById(studentId)
    ]);
    if (!membership || !profile || profile.role!=='student') throw new HttpError(404,'Student invitation not found.');
    if (authResult.error || !authResult.data.user) throw new HttpError(404,'Student account not found.');
    if (authResult.data.user.email_confirmed_at) throw new HttpError(409,'This student has already accepted the invitation.');
    const email = authResult.data.user.email;
    const {data:invited,error:inviteError} = await admin.auth.admin.generateLink({type:'invite',email,options:{redirectTo:`${config.studentAppUrl}/accept-invite`}});
    if (inviteError || invited?.user?.id !== studentId || !invited?.properties?.action_link) throw new HttpError(409,'The invitation could not be renewed. Contact your administrator; the student account has been preserved.');
    const invitationUrl = `${config.studentAppUrl}/accept-invite?confirmation_url=${encodeURIComponent(invited.properties.action_link)}`;
    return send(res,200,{id:studentId,name:profile.name,email,sectionName:section.name,invitationPrepared:true,invitationUrl});
  }

  const enrollmentMatch = path.match(/^\/api\/teacher\/sections\/(\d+)\/students\/([0-9a-f-]+)$/i);
  if (req.method === 'DELETE' && enrollmentMatch) {
    const teacher = await requireUser(req,'teacher');
    const section = await requireOwnedSection(teacher.id,enrollmentMatch[1]);
    const { error } = await admin.from('section_students').delete().eq('section_id',section.id).eq('student_id',enrollmentMatch[2]);
    if (error) throw error;
    return send(res,200,{ok:true});
  }

  if (req.method === 'GET' && path === '/api/teacher/dashboard') {
    const teacher = await requireUser(req, 'teacher');
    return send(res, 200, await facultyWorkspace(admin,teacher.id,url.searchParams));
  }
  if (req.method === 'GET' && ['/api/teacher/reviews','/api/teacher/directory'].includes(path)) {
    const teacher = await requireUser(req,'teacher');
    return send(res,200,path.endsWith('/reviews')?await facultyReviews(admin,teacher.id,url.searchParams):await facultyWorkspace(admin,teacher.id,url.searchParams,'students'));
  }
  if(req.method==='GET'&&path==='/api/teacher/review-students') {
    const teacher=await requireUser(req,'teacher');
    return send(res,200,await facultyReviews(admin,teacher.id,url.searchParams,'students'));
  }
  const reviewStudentMatch=path.match(/^\/api\/teacher\/review-students\/([0-9a-f-]+)$/i);
  if(req.method==='GET'&&reviewStudentMatch) {
    const teacher=await requireUser(req,'teacher');
    return send(res,200,await studentReviewWorkspace(admin,teacher.id,reviewStudentMatch[1],url.searchParams));
  }

  if(req.method==='GET'&&path==='/api/leaderboard'){
    const user=await requireUser(req);
    const board=await readLeaderboard(admin,user,url.searchParams,{facultyRankings:true});
    return send(res,200,await attachRankedFrames(admin,user,board),{'cache-control':'private, no-store'});
  }

  const leaderboardSettingsMatch=path.match(/^\/api\/teacher\/sections\/(\d+)\/leaderboard-settings$/);
  if(leaderboardSettingsMatch&&['GET','PATCH'].includes(req.method)){
    const teacher=await requireUser(req,'teacher');
    const body=req.method==='PATCH'?await parseBody(req,2048):undefined;
    return send(res,200,await leaderboardSettings(admin,teacher,leaderboardSettingsMatch[1],body));
  }

  if (req.method === 'POST' && path === '/api/assistant') {
    const teacher = await requireUser(req, 'teacher');
    if(assistantInFlight.has(teacher.id))throw new HttpError(409,'Wait for the current Ask Rizal reply before sending another question.');
    assistantInFlight.add(teacher.id);
    const assistantStarted=Date.now();
    try {
      const body=await parseBody(req,4096);
      limitAssistant(teacher.id,typeof body?.resultPage==='string'||Number.isSafeInteger(body?.choice)||typeof body?.studentFollowUp==='string');
      const awards=await facultyAwardsAnswer(admin,teacher,body);
      const hall=!awards&&body?.question?await facultyLeaderboardAnswer(admin,teacher,body):null;
      const reply=awards||hall||await runAssistant({teacher,body,admin,access,getCode:readTeacherJoinCode,appUrl:config.appUrl});
      console.info('ask-rizal.request',{outcome:'ok',ms:Date.now()-assistantStarted,cards:reply.cards?.length||0});
      return send(res,200,reply,{'cache-control':'private, no-store'});
    }catch(error){
      console.info('ask-rizal.request',{outcome:'failed',ms:Date.now()-assistantStarted,status:error instanceof HttpError?error.status:502});
      if(error instanceof HttpError)throw error;
      console.error('ask-rizal.records',{code:/^[A-Z0-9]{5,8}$/.test(error?.code||'')?error.code:'unexpected'});
      throw new HttpError(502,'Ask Rizal could not access RizLife records. Please try again.');
    }finally{assistantInFlight.delete(teacher.id);}
  }

  if (req.method === 'POST' && path === '/api/teacher/notifications/read') {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const ids = [...new Set(Array.isArray(body.ids) ? body.ids.map(Number) : [])];
    if (!ids.length || ids.length > 50 || ids.some(id=>!Number.isSafeInteger(id)||id<1)) throw new HttpError(400, 'Choose up to 50 valid notifications.');
    const { data:submissions, error:submissionError } = await admin.from('submissions').select('id,quest_id').in('id',ids);
    if (submissionError) throw submissionError;
    const questIds = [...new Set(submissions.map(item=>item.quest_id))];
    const { data:quests, error:questError } = questIds.length
      ? await admin.from('quests').select('id,section_id').in('id',questIds)
      : { data:[], error:null };
    if (questError) throw questError;
    const sectionIds = [...new Set(quests.map(item=>item.section_id))];
    const { data:sections, error:sectionError } = sectionIds.length
      ? await admin.from('sections').select('id').in('id',sectionIds).eq('teacher_id',teacher.id)
      : { data:[], error:null };
    if (sectionError) throw sectionError;
    const ownedSections = new Set(sections.map(item=>Number(item.id)));
    const questMap = new Map(quests.map(item=>[Number(item.id),item]));
    const allowed = new Set(submissions.filter(item=>ownedSections.has(Number(questMap.get(Number(item.quest_id))?.section_id))).map(item=>Number(item.id)));
    if (ids.some(id=>!allowed.has(id))) throw new HttpError(403, 'A notification is not available to this teacher.');
    const { data:authData, error:authError } = await admin.auth.admin.getUserById(teacher.id);
    if (authError || !authData.user) throw authError || new HttpError(404, 'Teacher account not found.');
    const metadata = authData.user.app_metadata || {};
    const oldIds = Array.isArray(metadata.rizlife_notification_reads) ? metadata.rizlife_notification_reads : [];
    const readIds = [...new Set([...oldIds.map(Number), ...ids])].filter(Number.isSafeInteger).slice(-50);
    const { error:updateError } = await admin.auth.admin.updateUserById(teacher.id, { app_metadata:{...metadata,rizlife_notification_reads:readIds} });
    if (updateError) throw updateError;
    return send(res, 200, { readIds });
  }

  const studentMatch = path.match(/^\/api\/teacher\/students\/([0-9a-f-]+)$/i);
  if (req.method === 'GET' && studentMatch) {
    const teacher = await requireUser(req, 'teacher');
    const section = await access.requireSection(teacher.id,url.searchParams.get('sectionId'));
    const { data:membership } = await admin.from('section_students').select('student_id').eq('section_id',section.id).eq('student_id',studentMatch[1]).maybeSingle();
    if (!membership) throw new HttpError(404,'Student is not enrolled in this class.');
    const { data:student } = await admin.from('profiles').select('*').eq('id',studentMatch[1]).eq('role','student').maybeSingle();
    if (!student) throw new HttpError(404, 'Student not found.');
    return send(res, 200, { student:{...student,email:''}, quests:await studentCard(student.id,[section.id]) });
  }

  const reviewMatch = path.match(/^\/api\/teacher\/submissions\/(\d+)$/);
  if (req.method === 'GET' && reviewMatch) {
    const teacher = await requireUser(req,'teacher');
    const {data:submission,error:submissionError} = await admin.from('submissions').select('*').eq('id',Number(reviewMatch[1])).maybeSingle();
    if (submissionError) throw submissionError;
    if (!submission) throw new HttpError(404,'Submission not found.');
    const {data:quest,error:questError} = await admin.from('quests').select('*').eq('id',submission.quest_id).maybeSingle();
    if (questError) throw questError;
    if (!quest) throw new HttpError(404,'Quest not found.');
    const reviewSection=await access.requireSection(teacher.id,quest.section_id);
    const {data:member,error:memberError} = await admin.from('section_students').select('student_id').eq('section_id',quest.section_id).eq('student_id',submission.student_id).maybeSingle();
    if (memberError) throw memberError;
    if (!member) throw new HttpError(404,'Student is no longer enrolled.');
    const historyPage=Number(url.searchParams.get('historyPage')||1);
    if(!Number.isSafeInteger(historyPage)||historyPage<1||historyPage>100000)throw new HttpError(400,'Choose a valid review history page.');
    const {data:attempts,count:historyTotal,error:historyError}=await admin.from('submissions').select('id,status,feedback,reviewed_at,reviewed_by',{count:'exact'}).eq('student_id',submission.student_id).eq('quest_id',submission.quest_id).lt('id',submission.id).order('id',{ascending:false}).range((historyPage-1)*20,historyPage*20-1);
    if(historyError)throw historyError;
    const reviewerIds=[...new Set([submission.reviewed_by,...attempts.map(row=>row.reviewed_by)].filter(Boolean))];
    const reviewers=await rowsByIds(ids=>admin.from('profiles').select('*').in('id',ids).order('id'),reviewerIds);
    const names=new Map(reviewers.map(row=>[row.id,facultyDisplayName(row)]));
    const events=await optionalMetadata(admin.from('review_events').select('*').in('submission_id',[submission.id,...attempts.map(row=>row.id)]));
    const eventMap=new Map(events.map(event=>[Number(event.submission_id),event]));
    const event=eventMap.get(Number(submission.id));
    const [signed]=await addEvidenceUrls([submission]);
    return send(res,200,{submission:{...signed,quest,teacher_id:reviewSection.teacher_id,teacher_name:event?.owner_name||reviewSection.teacher_name,
      reviewer_name:event?.reviewer_name||names.get(submission.reviewed_by)||null,attempt_number:event?.attempt_number||historyTotal+1,
      cross_section:Boolean(submission.reviewed_by&&submission.reviewed_by!==reviewSection.teacher_id),historyPage,historyTotal,
      review_history:attempts.map((row,index)=>({...row,attempt_number:eventMap.get(Number(row.id))?.attempt_number||historyTotal-(historyPage-1)*20-index,
        reviewer_name:eventMap.get(Number(row.id))?.reviewer_name||names.get(row.reviewed_by)||'Faculty'}))}});
  }
  if (req.method === 'PATCH' && reviewMatch) {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const section = await access.requireSection(teacher.id,body.sectionId);
    const status = String(body.status || '');
    const feedback = String(body.feedback || '').trim();
    if (!['verified','rejected'].includes(status) || feedback.length > 2000) throw new HttpError(400, 'Invalid decision or remarks longer than 2000 characters.');
    const { error } = await admin.rpc('review_submission', {
      p_actor:teacher.id, p_submission:Number(reviewMatch[1]), p_section:section.id,
      p_decision:status, p_remarks:feedback
    });
    if (error?.code === '40001' || error?.code === '23505') throw new HttpError(409, 'This submission has already been reviewed by another faculty member. Refresh to view the latest decision.');
    if (error?.code === '42501') throw new HttpError(403, 'Review access is no longer available.');
    if (error?.code === 'P0002') throw new HttpError(404, 'Submission not found.');
    if (error) throw error;
    return send(res, 200, { ok:true });
  }

  if (req.method === 'GET' && path === '/api/teacher/quests') {
    const teacher = await requireUser(req, 'teacher');
    const section = await access.requireSection(teacher.id,url.searchParams.get('sectionId'));
    const { data, error } = await admin.from('quests').select('*').eq('section_id',section.id).order('quest_slot');
    if (error) throw error;
    const questIds=data.map(quest=>quest.id);
    const {data:enrollments,error:studentError}=await admin.from('section_students').select('student_id,profiles!inner(active,role)').eq('section_id',section.id).eq('profiles.active',true).eq('profiles.role','student');
    if(studentError)throw studentError;
    const studentIds=enrollments.map(row=>row.student_id);
    const submissionResult=questIds.length&&studentIds.length
      ? {data:await latestQuestMetadata(admin,questIds,studentIds),error:null}
      : {data:[],error:null};
    if(submissionResult.error)throw submissionResult.error;
    const latest=new Map();
    for(const row of submissionResult.data){const key=`${row.student_id}:${row.quest_id}`;if(!latest.has(key))latest.set(key,row)}
    const completedByQuest=new Map(),pendingByQuest=new Map(),submittedByQuest=new Map();
    for(const row of latest.values()){const id=Number(row.quest_id);submittedByQuest.set(id,(submittedByQuest.get(id)||0)+1);if(row.status==='submitted')pendingByQuest.set(id,(pendingByQuest.get(id)||0)+1);if(row.status==='verified')completedByQuest.set(id,(completedByQuest.get(id)||0)+1);}
    return send(res, 200, { quests:data.map(quest=>({...quest,pending_count:pendingByQuest.get(Number(quest.id))||0,submission_count:submittedByQuest.get(Number(quest.id))||0,completed_count:completedByQuest.get(Number(quest.id))||0,student_count:studentIds.length})) });
  }

  if(req.method==='GET'&&path==='/api/teacher/task-classes'){
    const teacher=await requireUser(req,'teacher'),sections=await access.sections(teacher.id);
    const rows=await rowsByIds(ids=>admin.from('quests').select('id,section_id,quest_slot,active,draft').in('section_id',ids).order('id'),sections.map(s=>s.id));
    return send(res,200,{classes:sections.map(s=>({id:s.id,occupiedSlots:rows.filter(q=>q.section_id===s.id).map(q=>Number(q.quest_slot)),assigned:rows.filter(q=>q.section_id===s.id).length,published:rows.filter(q=>q.section_id===s.id&&q.active).length,drafts:rows.filter(q=>q.section_id===s.id&&q.draft).length}))});
  }
  if (req.method === 'POST' && path === '/api/teacher/quests') {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const section = await requireOwnedSection(teacher.id,body.sectionId);
    const record = {
      draft:body.draft === true,
      active:body.draft !== true,
      quest_slot:assertQuestSlot(body.questSlot),
      title:assertText(body.title,'Task title',120),
      description:questDescription(body.description),
      requirement:assertText(body.requirement,'Evidence requirement',500),
      ...(body.evidencePolicy == null ? {} : {evidence_policy:evidencePolicy(body.evidencePolicy)}),
      created_by:teacher.id,
      section_id:section.id
    };
    if(Array.isArray(body.sectionIds)){
      if(!record.evidence_policy)throw new HttpError(400,'Configure evidence requirements before publishing to classes.');
      const ids=[...body.sectionIds].map(Number).sort((a,b)=>a-b);
      if(!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<1))throw new HttpError(400,'Choose distinct owned classes.');
      if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.requestId||''))throw new HttpError(400,'A publishing request ID is required.');
      const {section_id,created_by,...definition}=record;
      const {data,error}=await admin.rpc('publish_task',{p_actor:teacher.id,p_request:body.requestId,p_sections:ids,p_definition:definition});
      if(['PGRST202','42883'].includes(error?.code))throw new HttpError(503,'The task publishing database update must be installed.');
      if(error?.code==='23505')throw new HttpError(409,'The selected slot is already assigned in at least one class. No tasks were published.');
      if(error?.code==='42501')throw new HttpError(403,'Only owned active classes can receive tasks.');
      if(error?.code==='22023')throw new HttpError(400,'Check the publishing selection and retry.');
      if(error)throw error;return send(res,201,{quest:data.find(q=>Number(q.section_id)===section.id)||data[0],quests:data});
    }
    const { data, error } = await admin.from('quests').insert(record).select('*').single();
    if (error?.code==='23505') throw new HttpError(409,'That Quest Card slot is already assigned in this class.');
    if (error) throw error;
    return send(res, 201, { id:data.id, quest:data });
  }

  const questMatch = path.match(/^\/api\/teacher\/quests\/(\d+)$/);
  if (req.method === 'PUT' && questMatch) {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const section = await requireOwnedSection(teacher.id,body.sectionId);
    const { data, error } = await admin.from('quests').update({
      draft:body.draft === true,
      ...(typeof body.draft === 'boolean' ? {active:!body.draft} : {}),
      quest_slot:assertQuestSlot(body.questSlot),
      title:assertText(body.title,'Task title',120),
      description:questDescription(body.description),
      requirement:assertText(body.requirement,'Evidence requirement',500),
      ...(body.evidencePolicy == null ? {} : {evidence_policy:evidencePolicy(body.evidencePolicy)})
    }).eq('id',Number(questMatch[1])).eq('section_id',section.id).select('*').maybeSingle();
    if (error?.code==='23505') throw new HttpError(409,'That Quest Card slot is already assigned in this class.');
    if (error) throw error;
    if (!data) throw new HttpError(404, 'Task not found.');
    return send(res, 200, { ok:true, quest:data });
  }

  const statusMatch = path.match(/^\/api\/teacher\/quests\/(\d+)\/status$/);
  if (req.method === 'PATCH' && statusMatch) {
    const teacher = await requireUser(req, 'teacher');
    const body = await parseBody(req);
    const section = await requireOwnedSection(teacher.id,body.sectionId);
    if (typeof body.active !== 'boolean') throw new HttpError(400, 'Active status is required.');
    const { data, error } = await admin.from('quests').update({ active:body.active, draft:false }).eq('id',Number(statusMatch[1])).eq('section_id',section.id).select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, 'Task not found.');
    return send(res, 200, { ok:true, quest:data });
  }

  throw new HttpError(404, 'API route not found.');
}

const mime = {
  '.html':'text/html; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.png':'image/png',
  '.webp':'image/webp',
  '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg',
  '.svg':'image/svg+xml',
};
export async function handleRequest(req,res) {
  try {
    setSecurityHeaders(res);
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req,res,url);
    const isPublicVerification=url.pathname==='/verify-certificate';
    const filePath = normalize(join(root, isPublicVerification?'verify-certificate.html':
      (/^\/(?:overview|tasks|reviews|classes|quests|submissions|leaderboard)(?:\/|$)/.test(url.pathname)||['/', '/accept-invite', '/student-setup', '/create-account'].includes(url.pathname)) ? 'index.html' : url.pathname.slice(1)));
    const pathFromRoot = relative(root, filePath);
    if (pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) throw new HttpError(403, 'Forbidden.');
    const file = await readFile(filePath);
    res.writeHead(200, { 'content-type':mime[extname(filePath)] || 'application/octet-stream' });
    res.end(file);
  } catch (error) {
    if (res.headersSent) return res.end();
    if (req.url?.startsWith('/api/')) {
      if (!error.status) console.error(error);
      return send(res, error.status || 500, { error:error.status ? error.message : 'The server could not complete the request.' });
    }
    res.writeHead(error.status || 404);
    res.end(error.message || 'Not found');
  }
}
