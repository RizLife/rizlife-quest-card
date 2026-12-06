# Academic lifecycle production readiness

## Current decision

The isolated Supabase setup and real Storage and Auth tests are deferred. The optional Windows procedure below is retained for future verification. Regular student and faculty workflows use the existing hosted Supabase Free project. Evidence preparation, section lifecycle and account retirement remain available in the pending implementation.

Leave `RIZLIFE_EVIDENCE_CLEANUP_ENABLED` and `RIZLIFE_PERMANENT_DELETION_ENABLED` unset or false. With those defaults the app rejects cleanup scheduling, retention-policy activation, permanent class deletion and permanent Auth deletion. Faculty can still archive eligible sections, and lifecycle administrators can retire accounts and preview a draft policy. The existing service-only implementation is retained for future verification.

Before reconsidering activation, verify actual object removal and protected references against isolated Storage, test Auth deletion on synthetic accounts, rehearse a full database and separate Storage-object restoration, and obtain institutional approval for retention, hold authority and any permanent deletion. These tasks are deferred and have not passed.

**Production decision. Keep destructive cleanup disabled.** The migration and browser flows passed locally. A real Storage integration run and restoration drill are still required. This review did not connect to production, deploy, or schedule cleanup.

Local results included 241 automated tests, 46 browser auth checks using mocked API responses, desktop and mobile lifecycle checks, enrollment and evidence workflows, scholar navigation, leaderboard layouts, task publishing and review, syntax checks, and both Vercel production builds. The isolated Storage harness passed syntax checks only.

| Component | Status | Release condition |
|---|---|---|
| Seven-day grace, pending reviews, archive and owner-only class deletion | READY | Tested on disposable PostgreSQL. Smoke-test a representative existing class with the deployed migration set. |
| Lifecycle dialog and dry-run inventory | READY | Local responsive browser and SQL checks passed. Production object counts and warning values require comparison with the Storage dashboard. |
| Retirement and permanent deletion of empty accounts | REQUIRES VERIFICATION | SQL guards, idempotency, and retained faculty history passed. Exercise real Auth deletion, existing sessions, OAuth, and privileged dashboard account-deletion procedures in staging. |
| Submissions, reviews, shared access, rankings, frames and certificates | REQUIRES VERIFICATION | Local regression coverage passed. Exercise migrated staging integrations. Certificate verification survived the cleanup fixture. Test issuance, revocation and reissue with finalized quests on staging. |
| Scholar Passport | BLOCKED | Git history identifies the old four-chapter Quest Card presentation. The intended location-based collectibles have no implementation on the available refs. |
| Storage deletion and reclaiming old orphans | BLOCKED | This workstation has no Supabase CLI or container runtime and no authorized isolated Supabase environment was supplied. The real Storage smoke test is ready to run on a fresh local stack. |
| Production scheduling and institutional disposition | NOT READY | Requires the real Storage test, rehearsed backup restoration, approved retention and hold policy, and explicit activation approval. |

## Safety findings

- A legacy attempt can retain a pending status even after a newer attempt is reviewed. The archive and retirement guards now check the latest attempt per quest and student. The cleanup check still examines every historical reference, including superseded attempts and files reused by another section.
- The orphan policy now leaves unknown path formats protected. It also protects app-shaped unattached uploads linked to an open hold. Referenced files still require authority from actual submission records. Historical URLs that cannot be reconciled to a trusted object key pause the worker. Resolve those records and verify any alternate Storage or S3 writers before activation.
- The last database authorization and Storage API call are separate operations. Final authorization records a handoff and grants a lease only once. A hold created first blocks matching files. A hold created after authorization is still recorded, blocks future matching dispatches, and returns an `unresolvedDispatches` count that is also written to the hold audit. The count includes authorized or ambiguous removals awaiting resolution. It is not a deletion count or guarantee of preservation. Use the lifecycle hold API so the operation participates in the same database lock. For an urgent hold with a positive count, disable the database policy, stop further worker invocations, let in-flight requests settle, and reconcile the audit and actual object bytes. If the institution requires immediate revocation up to physical removal, this worker does not meet that requirement.
- The lease avoids simultaneous normal claims. A timeout can still leave an ambiguous response or a request overlapping a later retry. Immutable object keys, fencing, a fresh authorization check and per-object reconciliation reduce the impact. The staging drill must confirm behavior with an independently interrupted request and overlapping sessions. Previously issued signed links can remain usable until expiration while the file still exists.
- Retirement revokes app and database workspace access while retaining the identity and academic records. It is neither a general Auth-admin deletion workflow nor a privacy erasure workflow. Keep lecturer account deletion and manual FK cascades under an administrative procedure. Historical training records and certificate identifiers must remain subject to the institution’s separate records policy.
- The 300-file cap limits writes and requests. Candidate discovery can still scan much of the bucket when nearly everything is protected, and the dry-run project total aggregates Storage metadata each page. Collect elapsed time, rows scanned, retries, and query plans at 300 and multi-term volumes before increasing the cap or running inventory repeatedly near peak traffic.

## Exact staging and production order

1. On Windows, run `wsl --install --no-distribution` in an Administrator PowerShell if WSL is missing. Restart if prompted, then run `wsl --update`. Install Docker Desktop with the WSL 2 backend and open it. Check `docker version` shows both Client and Server. For an institution-managed device, confirm Docker Desktop licensing or use an approved Docker-compatible runtime. A Supabase subscription is unnecessary for this workflow. [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)
2. Install Node.js 20 or later and PostgreSQL command-line tools (`psql` and `pg_dump`). Make their `bin` directory available on PATH. You do not need a separate running PostgreSQL service. Reopen VS Code and check `node --version`, `psql --version`, and `pg_dump --version`. The dump client must be at least as new as the local server's major version. [PostgreSQL for Windows](https://www.postgresql.org/download/windows/)
3. Open the RizLife folder in VS Code, then **Terminal → New Terminal → PowerShell**. Run `npm.cmd ci` if the workspace dependencies are missing. Use a fresh Supabase CLI stack outside the repository so the CLI cannot load the repo SQL implicitly or use a linked project. Standard loopback ports are 54321 (API) and 54322 (database). Run the following block from the RizLife repository.

```powershell
$rizlifeRepo = (Get-Location).Path
$rizlifeSandbox = Join-Path ([System.IO.Path]::GetTempPath()) ("rizlife-storage-qa-" + [guid]::NewGuid())
New-Item -ItemType Directory $rizlifeSandbox | Out-Null
Push-Location $rizlifeSandbox
npx.cmd supabase init
if ($LASTEXITCODE) { throw 'Supabase init failed' }
npx.cmd supabase start
if ($LASTEXITCODE) { throw 'Supabase start failed' }
npx.cmd supabase status
Pop-Location

$rizlifeSql = @(
  'schema', 'collaborative-review-migration', 'faculty-workspace-migration',
  'task-publishing-migration', 'student-review-workspace-migration',
  'campus-faculty-review-migration', 'scholar-leaderboard-migration',
  'faculty-scholar-rankings-migration', 'scholar-rewards-migration',
  'storage-migration', 'student-microsoft-auth-migration',
  'intelligent-enrollment-migration', 'evidence-storage-safety-migration',
  'academic-lifecycle-migration'
)
foreach ($rizlifeFile in $rizlifeSql) {
  psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -X -v ON_ERROR_STOP=1 -f (Join-Path $rizlifeRepo "supabase/$rizlifeFile.sql")
  if ($LASTEXITCODE) { throw "Disposable migration failed at $rizlifeFile" }
}
```

4. Use the local secret/service-role key printed by the CLI for `RIZLIFE_LOCAL_STORAGE_SERVICE_KEY`. The runner uses loopback endpoints only and requires an empty database for seeding. It creates synthetic Auth accounts, uploads PNG objects, and exercises a partial real remove by interrupting the response. The selective restore drill uses a PostgreSQL data dump of the fixture's certificate publication and a separate object download with SHA-256. It removes those two synthetic items, restores them through SQL and the Storage API, and compares the restored certificate verification, evidence bytes, and submission reference. This is a selective recovery exercise. Rehearse a full database and object restore separately before approval.

```powershell
$env:RIZLIFE_LOCAL_STORAGE_SERVICE_KEY = Read-Host 'Paste only the local Supabase secret key'
node scripts/check-lifecycle-storage-local.mjs --disposable-local --restore-drill
# After the newly uploaded orphan is at least 24 hours old, with the same stack running
node scripts/check-lifecycle-storage-local.mjs --disposable-local --aged-orphan
```

5. After both tests succeed, stop the isolated stack by running `npx.cmd supabase stop` from `$rizlifeSandbox`. Preserve the synthetic artifacts if needed for QA. The runner takes no production credentials.

Complete the staging checks with a second app client. Submit an image while a worker is holding a claim, confirm the trusted upload gets a fresh key if the old one has been fenced, and verify both clients converge for identical new uploads. Confirm a retained file still downloads through an authorized faculty signed URL. Use a historical fixture with the exact same key referenced by two sections and verify it survives while one reference remains protected. Interrupt the runner between authorization and Storage, and between Storage and completion. Re-run after lease expiry and reconcile the same fixture. Check browser-role denial, legacy URL blocking, retirement and rejoin denial, and archive/retention boundaries. Record actual byte downloads, metadata checks, service limits, timing and the Supabase dashboard result. [Supabase local stack](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Supabase Storage API](https://supabase.com/docs/guides/storage/management/delete-objects)

For production, compare its installed schema, grants, Auth hooks, views and bucket configuration to the staged baseline. Confirm the campus review, scholar awards, private evidence bucket and Microsoft Auth prerequisites. Apply any missing approved prerequisites before the three pending migrations, in this order: `intelligent-enrollment-migration.sql`, `evidence-storage-safety-migration.sql`, and `academic-lifecycle-migration.sql`. Coordinate the app rollout on both portals after SQL and PostgREST schema refresh. The new upload code depends on the reservation RPC. The migration leaves existing sections unassigned and preserves their current behavior until a term is assigned.

Set the approved environment’s `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SECRET_KEY` on each app. Check that `RIZLIFE_PORTAL` is `faculty` or `student` as appropriate, `APP_URL` is that portal’s origin, and `STUDENT_PORTAL_URL` on Faculty points to the matching Student portal. Use staging-only values in staging. Preserve existing certificate verification settings and Microsoft OAuth configuration, and confirm the registered Student callback matches the environment.

Before changing production, take a consistent PostgreSQL backup and separately export the private object bytes with a path-and-checksum manifest. Back up Auth configuration and hooks, RLS and permissions, term and role configuration, and certificate verification settings. Protect copies with approved access and retention. Restore both the database and object bytes to an isolated instance and verify evidence access and existing certificate verification. Supabase database backups include Storage metadata and do not contain the object bytes. [Supabase backup scope](https://supabase.com/docs/guides/platform/backups)

With the scheduler still disabled, verify the new RPCs and their grants, compare record counts, sample sign-in and signed evidence, review a submission, open a shared class, verify an existing certificate, test navigation on desktop and mobile, inspect dry-run counts and record current database, storage, and egress usage. Only after institutional approval, configure the DB policy and grant the designated role. Set `RIZLIFE_EVIDENCE_CLEANUP_ENABLED=true` and `CRON_SECRET` on the Faculty project only. A separate approved deployment can register `GET /api/internal/evidence-cleanup` daily, for example `0 18 * * *` UTC. Confirm Vercel account usage terms for the institutional workload. The daily batch uses the existing Vercel function and counts toward applicable usage. [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Vercel Hobby terms](https://vercel.com/docs/plans/hobby)

Flag and policy changes are reversible. Removing a cron is an operational pause. Keep lifecycle migration data and safe class-deletion guards during app recovery. For accidental deletion, pause and drain the worker, identify exact keys from audit, verify the backup hashes, restore bytes through the Storage API in an isolated copy first, and reconcile removal markers and fences only after matching metadata and permissions. Database rollback by itself cannot recover bytes. Auth hard deletion and restore require a separate tested identity-recovery process.

## Multi-term capacity

| Resource | Planning estimate or action |
|---|---|
| File storage | One term models 558–668 MB for 250–300 learners. At 300, half-overlap models 1,007 MB, full overlap 1,331 MB, and successful eligible cleanup with modeled carryover 683.3 MB. At the model's 15 MB of avatar storage per 300 learners, five retained cohorts add about 75 MB to Term 6, or about 743 MB before any retained images. The evidence worker does not delete avatars. |
| Submission and review growth | Under the moderate image scenario, 3,750–4,500 image attempts per term, plus any link/text attempts. Review-event counts depend on actual reviews. At six 300-student terms, image attempts alone total 27,000. |
| Retired accounts and certificates | Up to 1,800 student identities and at most 1,800 initial awards across six 300-student terms if all qualify. Reissues, revocations, and reward records add rows. On-demand PDFs avoid permanent copies. |
| Queue and audit growth | Up to about 4,320 removed-object tombstones and success events per moderate term, plus retries and administrative actions. Six terms at that rate add about 25,920 per table. Retain tombstones until an approved plan prevents key reuse. |
| PostgreSQL bytes | No production measurement was taken. Record `pg_database_size(current_database())` and `pg_total_relation_size` for submissions, indexes, review events, profiles, Auth, certificates, lifecycle audit, and queue before and after each term. Watch the 500 MB database limit separately from object capacity. |
| Egress | Approximately 1.62–1.94 GB of images per term for 250–300 learners if every distinct image is fetched twice by faculty and once by students. Review bursts, other traffic and repeated downloads add usage. Compare actual uncached and cached usage with their separate allowances. |
| Scheduler | At 300 objects per successful daily run, 4,320 objects need at least 15 daily runs. Holds and retries extend that interval. Check free capacity before a new cohort uploads evidence. |

These are scenarios. Only five quest definitions are published, and evidence requirements for quests 6–24 remain unknown. Avoid shrinking detailed images further to meet the target. Check actual objects per learner, mean and p95 bytes, and overlap before assigning capacity. [Supabase Free limits](https://supabase.com/pricing)

### Avatar retention

Uploads live in the private `profile-avatars` bucket at random versioned paths. The current avatar is referenced by `profiles.avatar_path`, and successful replacements or user removals try to remove the old object. Retirement preserves the pointer, and an account with an avatar is ineligible for hard deletion. The submission-evidence worker only accesses its own bucket. The reviewed scholarship and certificate schemas do not store avatar object keys.

If the institution approves avatar disposal, start with a read-only list of old bucket objects with no exact reference anywhere in retained profiles or approved external records. Failed uploads and interrupted replacements can leave these behind. Use an approved grace period and recheck after excluding in-flight avatar changes. Preserve every referenced object. A retired user's current avatar can become eligible only after a separately authorized pointer removal. No avatar purge or account cleanup was added.

### Scholar Passport history

`9938e67` introduced an “Expedition passport” presentation for the existing Quest Card, in four thematic chapters of six slots. Its progress was derived from verified submissions. `bdd06a4` removed the chapter renderer when it switched to the shared Quest Card. Some styling and earlier documentation remained. The available refs include local `main` and the cached `origin/main` and `origin/admin_branch`. No separate passport route, migration, location-to-quest mapping, or collectible-stamp records for Calamba, Manila, Madrid or Dapitan were found. The Calamba example in history was a fixture quest title. The existing Scholar Profile Frames still use their independent rules, unlocks and equipped preferences.
