import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createAuthorizer} from '../src/server/auth.mjs';
import {institutionalIdentity, microsoftAuth} from '../src/server/microsoft-auth.mjs';

const tenant = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const subject = '33333333-3333-4333-8333-333333333333';
const session = '44444444-4444-4444-8444-444444444444';
const teacher = '55555555-5555-4555-8555-555555555555';
const otherStudent = '66666666-6666-4666-8666-666666666666';
const otherSession = '77777777-7777-4777-8777-777777777777';
const consumerTenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
const email = 'qa@student.apc.edu.ph';
const identity = {iss:`https://login.microsoftonline.com/${tenant}/v2.0`, email, email_verified:true,
  custom_claims:{tid:tenant, oid:subject, xms_edov:'1', given_name:'Juana'}};
const user = {id:actor, email, email_confirmed_at:'2026-01-01', identities:[{provider:'azure', identity_data:identity}]};
const jwt = method => `header.${Buffer.from(JSON.stringify({session_id:session, amr:[{method}]})).toString('base64url')}.signature`;

test('Microsoft sign-in accepts multiple issuers with a verified APC student email', () => {
  assert.equal(institutionalIdentity(user).given_name, 'Juana');
  for (const issuerTenant of [otherStudent, consumerTenant]) {
    const altered = {...identity, iss:`https://login.microsoftonline.com/${issuerTenant}/v2.0`, custom_claims:{...identity.custom_claims,tid:issuerTenant}};
    assert.equal(institutionalIdentity({...user,identities:[{provider:'azure',identity_data:altered}]}).tid,issuerTenant);
  }
  for (const patch of [{tid:otherStudent}, {xms_edov:false}, {oid:undefined}]) {
    const altered = {...identity, custom_claims:{...identity.custom_claims,...patch}};
    assert.equal(institutionalIdentity({...user, identities:[{provider:'azure', identity_data:altered}]}), null);
  }
  for (const invalidEmail of ['qa@gmail.com', 'qa@outlook.com', 'qa@student.apc.edu.ph.example.com', 'qa@@student.apc.edu.ph', 'qa@apc.edu.ph']) {
    const altered = {...identity,email:invalidEmail,iss:`https://login.microsoftonline.com/${consumerTenant}/v2.0`,custom_claims:{...identity.custom_claims,tid:consumerTenant}};
    assert.equal(institutionalIdentity({...user,email:invalidEmail,identities:[{provider:'azure',identity_data:altered}]}), null);
  }
  assert.equal(institutionalIdentity({...user,identities:[],user_metadata:identity}), null);
  assert.equal(institutionalIdentity({...user,identities:[{provider:'azure',identity_data:{...identity,email_verified:false}}]}),null);
});

test('the PKCE flow exchanges only a browser-bound code, with fixed redirects for failure and success', async () => {
  let exchanged;
  let recorded;
  let signedInUser = user;
  const config = {microsoftStudentSignIn:true, appUrl:'https://rizlife.test', supabaseUrl:'https://db.test', publicKey:'publishable'};
  const auth = microsoftAuth({config, createAuthClient:() => ({auth:{getUser:async () => ({data:{user:signedInUser}})}}),
    admin:{rpc:async (...args) => {recorded = args; return {data:'setup'};}},
    fetchToken:async (url, options) => {
      exchanged = {url:url.href,...JSON.parse(options.body)};
      return Response.json({access_token:jwt('oauth'), refresh_token:'test-refresh'});
    },
  });
  const start = auth.begin('rizlife.test');
  const redirect = new URL(start.location);
  const verifier = start.cookies[0].match(/^rizlife_ms_pkce=([^;]+)/)[1];
  assert.match(start.cookies[0], /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  assert.equal(redirect.searchParams.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(redirect.searchParams.get('scopes'), 'email,profile');
  assert.equal(redirect.searchParams.get('redirect_to'), 'https://rizlife.test/api/auth/microsoft/callback');
  assert.equal(auth.begin('preview.test').location, 'https://rizlife.test/api/auth/microsoft/start');
  const request = {headers:{cookie:`rizlife_ms_pkce=${verifier}`}};
  const callback = new URL('https://rizlife.test/api/auth/microsoft/callback?code=sample');
  assert.equal((await auth.callback({headers:{}},callback)).location, '/?microsoft=expired');
  assert.equal((await auth.callback(request,new URL('?error=access_denied',callback))).location, '/?microsoft=cancelled');
  assert.equal(exchanged, undefined);
  signedInUser = {...user,email:'qa@outlook.com'};
  const denied = await auth.callback(request,callback);
  assert.equal(denied.location,'/?microsoft=denied');
  assert.equal(denied.session,undefined);
  assert.equal(recorded,undefined);
  await assert.rejects(auth.setupAccount({headers:{cookie:`rizlife_access=${jwt('oauth')}`}}),{status:401});
  signedInUser = user;
  const result = await auth.callback(request,callback);
  assert.equal(result.location, '/student-setup');
  assert.match(result.cookies[0], /Max-Age=0/);
  assert.deepEqual(exchanged,{url:'https://db.test/auth/v1/token?grant_type=pkce',auth_code:'sample',code_verifier:verifier});
  assert.deepEqual(recorded,['record_student_microsoft_session',{p_user:actor,p_session:session,p_tenant:tenant,p_subject:subject}]);
});

test('workspace API rejects expired, unbound and incomplete student sessions while retaining faculty password sign-in', async () => {
  let profile = {id:actor, name:'APC Student', active:true, role:'student', student_number:'2026-12345'};
  let sessionAllowed = false;
  const admin = {from(table) {
    return {select(){return this;}, eq(){return this;}, async maybeSingle(){return {data:table === 'profiles' ? profile : sessionAllowed ? {id:session} : null};}};
  }};
  const createAuthClient = () => ({auth:{getUser:async token => token === 'expired' ? {data:{user:null},error:{}} : {data:{user}}}});
  const microsoft = microsoftAuth({config:{microsoftStudentSignIn:true},admin,createAuthClient});
  const authorize = createAuthorizer({admin,createAuthClient,microsoft});
  const request = (token) => ({headers:{authorization:`Bearer ${token}`}});
  await assert.rejects(authorize(request('expired')), {status:401});
  await assert.rejects(authorize(request(jwt('oauth'))), {status:401});
  sessionAllowed = true;
  assert.equal((await authorize(request(jwt('oauth')),'student')).id,actor);
  profile.student_number = '';
  await assert.rejects(authorize(request(jwt('oauth'))), {status:409});
  profile = {...profile,role:'teacher'};
  await assert.rejects(authorize(request(jwt('oauth'))), {status:401});
  assert.equal((await authorize(request(jwt('password')),'teacher')).role,'teacher');
});

test('SQL migration enforces approval, enrollment association, unique IDs and session-based RLS', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id));
    create table auth.identities(user_id uuid references auth.users(id), provider text, identity_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table storage.objects(bucket_id text); alter table storage.objects enable row level security;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(await readFile(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
  const migration = await readFile(new URL('../supabase/student-microsoft-auth-migration.sql',import.meta.url),'utf8');
  await db.exec(migration);
  await db.query('insert into public.student_microsoft_settings(tenant_id) values ($1)',[tenant]);
  await db.exec('alter table public.student_microsoft_settings alter column tenant_id set not null');
  await db.exec(migration);
  await db.query('insert into auth.users values ($1,$2,now()),($3,$4,now()),($5,$6,now())',
    [actor,email,teacher,'faculty@apc.edu.ph',otherStudent,'enrolled@student.apc.edu.ph']);
  await db.query('insert into auth.identities values ($1,\'azure\',$2)',[actor,JSON.stringify(identity)]);
  const otherIdentity = {...identity, email:'enrolled@student.apc.edu.ph', iss:`https://login.microsoftonline.com/${otherStudent}/v2.0`,
    custom_claims:{...identity.custom_claims, tid:otherStudent, oid:otherStudent}};
  await db.query('insert into auth.identities values ($1,\'azure\',$2)',[otherStudent,JSON.stringify(otherIdentity)]);
  await db.query('insert into auth.sessions values ($1,$2),($3,$4)',[session,actor,otherSession,otherStudent]);
  await db.query("insert into public.profiles(id,name,role) values ($1,'APC Faculty','teacher'),($2,'Enrolled Student','student')",[teacher,otherStudent]);
  await db.query("insert into public.sections(id,teacher_id,name) values (1,$1,'IT243')",[teacher]);
  await db.query('insert into public.section_students(section_id,student_id) values (1,$1)',[otherStudent]);
  const codeHash = 'a'.repeat(64);
  await db.query("insert into public.section_join_codes(section_id,code,code_hash,created_by,expires_at) values (1,'RZ-ABC123-DEF456',$1,$2,now()+interval '1 day')",[codeHash,teacher]);
  const value = async (sql, args) => (await db.query(sql,args)).rows[0].result;
  const hook = (id, authentication_method) => value('select public.rizlife_student_access_token_hook($1) result',[JSON.stringify({user_id:id,authentication_method,claims:{}})]);
  assert.deepEqual(await hook(actor,'oauth'),{claims:{}});
  assert.deepEqual(await hook(otherStudent,'oauth'),{claims:{}});
  await db.query("update auth.users set email = 'not-a-student@outlook.com' where id = $1",[otherStudent]);
  assert.equal((await hook(otherStudent,'oauth')).error.http_code,403);
  await db.query("update auth.users set email = 'enrolled@student.apc.edu.ph' where id = $1",[otherStudent]);
  assert.equal((await hook(teacher,'oauth')).error.http_code,403);
  assert.equal((await hook(otherStudent,'password')).error.http_code,403);
  assert.deepEqual(await hook(teacher,'password'),{claims:{}});

  const record = (id, sid, oid = subject, issuerTenant = tenant) => value('select public.record_student_microsoft_session($1,$2,$3,$4) result',[id,sid,issuerTenant,oid]);
  const setup = (number = null, hash = null, id = actor, sid = session, issuerTenant = tenant) => value('select public.complete_student_microsoft_setup($1,$2,$3,$4,$5,$6) result',[id,sid,issuerTenant,number ? 'APC Student' : null,number,hash]);
  assert.deepEqual(await setup(),{status:'denied'});
  assert.equal(await record(actor,session),'setup');
  assert.equal(await record(otherStudent,otherSession),null);
  assert.equal(await record(otherStudent,otherSession,otherStudent,otherStudent),'setup');
  assert.deepEqual(await setup(),{status:'setup',needsCode:true});
  assert.deepEqual(await setup('2026-12345','wrong'),{status:'invalid_code'});
  assert.deepEqual(await setup('2026-12345',codeHash),{status:'pending'});
  assert.deepEqual(await setup('2026-12345',codeHash),{status:'pending'});
  await assert.rejects(setup('2026-12345',null,otherStudent,otherSession,otherStudent),{code:'23505'});
  assert.deepEqual(await setup('2026-67890',null,otherStudent,otherSession,otherStudent),{status:'ready'});
  assert.equal(await value('select count(*)::int result from public.section_students where student_id = $1',[otherStudent]),1);

  async function readOwnProfile(sid) {
    await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,session_id:sid})]);
    await db.exec('set role authenticated');
    try { return await value('select count(*)::int result from public.profiles where id = $1',[actor]); }
    finally { await db.exec('reset role'); }
  }
  assert.equal(await readOwnProfile(session),0);
  await db.query("update public.pending_student_requests set status='rejected' where student_id=$1",[actor]);
  assert.deepEqual(await setup(),{status:'rejected'});
  await db.query("update public.pending_student_requests set status='approved' where student_id=$1",[actor]);
  await db.query('update public.profiles set active=true where id=$1',[actor]);
  assert.deepEqual(await setup(),{status:'ready'});
  assert.equal(await readOwnProfile(otherSession),0);
  assert.equal(await readOwnProfile(session),1);
  await db.query('delete from auth.sessions where id=$1',[session]);
  assert.equal(await readOwnProfile(session),0);
});
