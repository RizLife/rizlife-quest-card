// Run only against a fresh local Supabase CLI project. See the rollout report.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { runEvidenceCleanup } from '../src/server/academic-lifecycle.mjs';

if (!process.argv.includes('--disposable-local') || !process.env.RIZLIFE_LOCAL_STORAGE_SERVICE_KEY) {
  throw new Error('Start a fresh local Supabase stack and supply its service key and --disposable-local.');
}

const admin = createClient('http://127.0.0.1:54321', process.env.RIZLIFE_LOCAL_STORAGE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = admin.storage.from('submission-evidence');
const localDatabase = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const db = sql => execFileSync('psql', [
  '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', localDatabase,
], { encoding: 'utf8', input: sql }).trim();

async function data(promise) {
  const result = await promise;
  if (result.error) throw result.error;
  return result.data;
}

function assertNotFound({ error }) {
  assert.ok(error, 'The removed object must no longer download.');
  assert.match([error.statusCode, error.status, error.code, error.message].join(' '), /404|not.?found/i);
}

if (process.argv.includes('--aged-orphan')) {
  const orphan = db(`
    select o.name from storage.objects o
    where o.bucket_id='submission-evidence' and o.name like '%/102/sha256-${'b'.repeat(64)}.png'
      and o.created_at<=now()-interval '1 day'
      and (select count(*) from auth.users)=2
      and not exists(select 1 from auth.users where email not like '%@example.test')
      and exists(select 1 from public.evidence_retention where enabled and approval_reference='Disposable test fixture')
      and (select count(*) from public.evidence_cleanup_queue where removed_at is not null)=2;
  `);
  assert.match(orphan, /^[0-9a-f-]+\/102\/sha256-[b]{64}\.png$/, 'Run after the synthetic orphan is 24 hours old.');
  const results = await Promise.all([runEvidenceCleanup(admin), runEvidenceCleanup(admin)]);
  assert.equal(results.reduce((total, result) => total + result.removed, 0), 1);
  assertNotFound(await bucket.download(orphan));
  console.log('Aged synthetic orphan removed exactly once across two concurrent workers.');
  process.exit(0);
}

assert.equal(db("select (not exists(select 1 from auth.users) and not exists(select 1 from storage.objects) and not exists(select 1 from public.sections))::int;"), '1', 'The disposable database must be empty.');

const fixture = randomUUID();
const account = role => data(admin.auth.admin.createUser({
  email: `${role}-${fixture}@example.test`, email_confirm: true, password: randomUUID(),
}));
const [{ user: teacher }, { user: student }] = await Promise.all([account('teacher'), account('student')]);
const manage = (action, params) => data(admin.rpc('lifecycle_manage', {
  p_actor: teacher.id, p_action: action, p_data: params,
}));

db(`
insert into public.profiles(id,name,role) values ('${teacher.id}','Fixture teacher','teacher'),('${student.id}','Fixture student','student');
insert into public.lifecycle_admins(id) values ('${teacher.id}');
insert into public.sections(id,teacher_id,name,academic_term) values
  (101,'${teacher.id}','Cleanup old','Fixture term'), (102,'${teacher.id}','Cleanup active','Next term');
insert into public.section_students(section_id,student_id) values (101,'${student.id}'),(102,'${student.id}');
insert into public.quests(id,section_id,quest_slot,title,description,requirement,evidence_policy) values
  (101,101,1,'Fixture activity','Instructions','Image','{"mode":"either","types":["image"]}'),
  (102,102,1,'Fixture activity','Instructions','Image','{"mode":"either","types":["image"]}');
`);

const hash = `${student.id}/101/sha256-${'a'.repeat(64)}.png`;
const legacy = `${student.id}/101/${randomUUID()}.png`;
const active = `${student.id}/102/${randomUUID()}.png`;
const orphan = `${student.id}/102/sha256-${'b'.repeat(64)}.png`;
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv5sAAAAASUVORK5CYII=', 'base64');
await Promise.all([hash, legacy, active, orphan].map(path => data(bucket.upload(path, bytes, { contentType: 'image/png', upsert: false }))));

db(`
insert into public.submissions(student_id,quest_id,evidence_type,evidence,status) values ('${student.id}',101,'image','${legacy}','rejected');
insert into public.submissions(student_id,quest_id,evidence_type,evidence,status) values ('${student.id}',101,'image','${hash}','rejected');
insert into public.submissions(student_id,quest_id,evidence_type,evidence,status) values ('${student.id}',101,'image','${hash}','verified');
insert into public.submissions(student_id,quest_id,evidence_type,evidence,status) values ('${student.id}',102,'image','${active}','submitted');
`);
const term = await manage('term', { label: 'Fixture term', endsAt: '2000-01-01T00:00:00Z' });
await manage('assign_term', { section: 101, termId: term.termId });
await manage('archive', { section: 101 });
assert.deepEqual(await runEvidenceCleanup(admin), { claimed: 0, removed: 0, retry: 0 });

// Test-only policy. A fresh orphan must survive its minimum age.
await manage('policy', { startEvent: 'term_end', evidenceDays: 0, orphanDays: 1, enabled: true, approvalReference: 'Disposable test fixture' });
const candidates = await data(admin.rpc('evidence_cleanup_claim', { p_limit: 10 }));
assert.deepEqual(candidates.map(job => job.path).sort(), [legacy, hash].sort());
assert.equal(await data(admin.rpc('evidence_reserve_upload', { p_path: hash })), false);
const hold = await manage('hold', { section: 101, reason: 'Synthetic late hold' });
assert.equal(hold.unresolvedDispatches, 0);
assert.deepEqual(await data(admin.rpc('evidence_cleanup_authorize', { p_jobs: candidates })), []);
await manage('release', { holdId: hold.holdId });
assert.equal((await data(admin.rpc('evidence_cleanup_authorize', { p_jobs: candidates }))).length, 2);
assert.deepEqual(await data(admin.rpc('evidence_cleanup_authorize', { p_jobs: candidates })), []);
const authorizedHold = await manage('hold', { section: 101, reason: 'Synthetic hold after authorization' });
assert.equal(authorizedHold.unresolvedDispatches, 2);
await manage('release', { holdId: authorizedHold.holdId });
db('update public.evidence_cleanup_queue set next_at=now() where fenced_at is not null;');

// Remove one real object and drop the response to exercise partial failure.
const lostResponse = {
  rpc: admin.rpc.bind(admin),
  storage: { from: () => ({ async remove(paths) {
    await data(bucket.remove(paths.filter(path => path === hash)));
    throw new Error('Synthetic interrupted response');
  } }) },
};
assert.deepEqual(await runEvidenceCleanup(lostResponse), { claimed: 2, removed: 1, retry: 1 });
await data(bucket.download(legacy));
db('update public.evidence_cleanup_queue set next_at=now() where removed_at is null and fenced_at is not null;');
assert.deepEqual(await runEvidenceCleanup(admin), { claimed: 1, removed: 1, retry: 0 });
assert.deepEqual(await runEvidenceCleanup(admin), { claimed: 0, removed: 0, retry: 0 });

for (const removed of [legacy, hash]) {
  assertNotFound(await bucket.download(removed));
}
for (const protectedPath of [active, orphan]) {
  const contents = await data(bucket.download(protectedPath));
  assert.deepEqual(Buffer.from(await contents.arrayBuffer()), bytes);
}
assert.equal(db('select count(*) from public.submissions where evidence_removed_at is not null;'), '3');

db("update public.submissions set status='verified' where quest_id=102;");
assert.deepEqual(await manage('retire_student', { student: student.id }), { retired: true, canDeleteAuth: false });
assert.ok((await admin.auth.admin.deleteUser(student.id)).error, 'Auth must reject hard deletion of the retained account.');
assert.equal((await data(admin.auth.admin.getUserById(student.id))).user.id, student.id);
const { user: empty } = await account('empty');
db(`insert into public.profiles(id,name,role) values ('${empty.id}','Fixture empty student','student');`);
assert.deepEqual(await manage('retire_student', { student: empty.id }), { retired: true, canDeleteAuth: true });
await data(admin.auth.admin.deleteUser(empty.id));
assert.ok((await admin.auth.admin.getUserById(empty.id)).error);
assert.deepEqual(await manage('retire_student', { student: empty.id }), { retired: true, canDeleteAuth: true, alreadyDeleted: true });

if (process.argv.includes('--restore-drill')) {
  // Exercise selective recovery on this fixture, keeping the immutable issuance row intact.
  const token = randomBytes(32).toString('hex');
  db(`
    insert into public.scholar_certificates(student_id,issuer_id,section_id,recipient,issuer,section_name,term,
      template_version,award_title,course_title,achievement,verification_origin,finalized_signature,evidence_snapshot)
    values ('${student.id}','${teacher.id}',101,'Fixture student','Fixture teacher','Cleanup old','Fixture term',
      1,'Fixture award','Fixture course','Completed','https://example.test','fixture-signature','[]');
    insert into public.scholar_certificate_publication(certificate_id,token,display_name,approved_by)
      select id,'${token}',recipient,'${teacher.id}' from public.scholar_certificates;
  `);
  const verify = () => JSON.parse(db(`select coalesce(public.scholar_public_verify('${token}',0),'null'::jsonb);`));
  const before = verify();
  assert.equal(before.revoked, false);
  const directory = await mkdtemp(join(tmpdir(), 'rizlife-restore-fixture-'));
  const publicationDump = join(directory, 'certificate-publication.sql');
  const backupObject = join(directory, 'evidence.png');
  const digest = buffer => createHash('sha256').update(buffer).digest('hex');
  const bytesBefore = Buffer.from(await (await data(bucket.download(active))).arrayBuffer());
  execFileSync('pg_dump', ['--data-only', '--table=public.scholar_certificate_publication', '--file', publicationDump, localDatabase]);
  await writeFile(backupObject, bytesBefore);
  await writeFile(join(directory, 'object-manifest.json'), JSON.stringify({ path: active, sha256: digest(bytesBefore) }));

  db(`delete from public.scholar_certificate_publication where token='${token}';`);
  await data(bucket.remove([active]));
  assert.notDeepEqual(verify(), before);
  assertNotFound(await bucket.download(active));
  execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '--file', publicationDump, localDatabase]);
  await data(bucket.upload(active, await readFile(backupObject), { contentType: 'image/png', upsert: false }));
  assert.deepEqual(verify(), before);
  assert.equal(digest(Buffer.from(await (await data(bucket.download(active))).arrayBuffer())), digest(bytesBefore));
  assert.equal(db(`select count(*) from public.submissions where evidence='${active}' and evidence_removed_at is null;`), '1');
  console.log('Selective database and Storage restore passed, including certificate verification and evidence SHA-256.');
}

console.log('Real Storage and Auth fixture passed. Run the aged orphan case after 24 hours.');
