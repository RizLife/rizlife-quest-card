# Unified staff workspace rollout

The Faculty Vercel project serves both Faculty and Administration. The Student project continues to use the current Microsoft sign-in and Student routes. Administration is a read-only pilot on `feature/unified-staff-workspaces`. The pilot flag is off by default. Automatic Vercel deployment for this branch is disabled until an isolated preview is prepared.

## What is included

- Administration has dedicated Overview, Faculty, Students, Classes, Academic Terms, Storage & Retention, and Audit Logs views under `/admin`. The switcher appears below the brand for staff with the read grant. The active workspace is labelled, and Faculty teaching links keep their current URLs.
- Both workspaces read the same staff session cookies. Switching between workspaces uses a same-origin navigation to clear the prior page and its requests. Within Administration, links use in-page routing and cancel stale requests. The home route uses a per-account browser preference only after the server confirms Administration access. Deep links take precedence.
- Counts come from the database. Overview separates the four account and class counters from academic activity. Verified completions count the latest verified attempt for each enrolled student and quest. Class status includes the seven-day grace period. Directories and audit lists page at 25 rows. Storage total is an estimate from object metadata, reports missing file sizes and includes no object names or evidence URLs.
- Phase one audit results show event type, source, and Manila time. Directory results show names and status, plus class or term context where applicable. No emails, student numbers, evidence, private audit payloads, or exports are returned.

## Permission boundary

The server checks for the Faculty deployment, an authenticated active teacher account, and a current Administration grant. The SQL read function repeats the role and grant check on every request. Only the server's service-role connection can execute these read functions. The grant table has RLS enabled and no API-role read or write grants. Request parameters cannot select the actor, and local preference and UI state confer no rights.

Administration grants do not modify class ownership, delegated access, existing campus review policy, academic lifecycle permissions, awards permissions, or certificate issuance. The existing campus review migration gives active faculty review access to active sections where installed. Its scope stays as configured, independent of this pilot. Future write capabilities need separate grants and migrations. The current constraint accepts only `workspace.read`.

Successful Administration responses use `Cache-Control: private, no-store`. Hiding the tab, navigating away, or signing out clears displayed administrative data and cancels pending requests. Returning to a hidden tab triggers a fresh authorized read. A visible page calls `GET /api/admin/session` around 55 seconds after the preceding validation began. A successful check leaves the current page, focus, and pagination intact. Revocation clears the data as soon as a denied response arrives. A failed or late check cannot extend the 60-second display deadline. Browser scheduling while a device is asleep is outside the app’s control. The app checks the deadline when it resumes and cancels stale requests. Screenshots or manual copies made while access was authorized cannot be recalled.

## Hosted readiness

The production Data API recognized `faculty_latest_attempts`, both faculty reporting views, the required lifecycle and enrollment columns, and the lifecycle and enrollment RPCs probed. After the operator applied the Administration migration, the service-role permission check returned `false` for an ungranted test UUID. The data RPC denied that UUID, anonymous calls to both RPCs were denied, and direct grant-table reads were denied to both API roles. Direct service-role reads of `scholar_certificates` and `scholar_catalog_audit` were denied with `42501`. Validate that the owner of the reporting function can supply those metrics in staging.

Use the [read-only catalog check](staff-administration-schema-check.sql) to confirm applied migration history, function owners, grants, and Storage policies. The operator's trigger output confirmed that lifecycle, enrollment audit, and evidence guards are installed. The migration ledger is outside the Data API schema. SQL Editor changes can be absent from the CLI migration history, so reconcile both sources before running SQL. [Supabase migration history](https://supabase.com/docs/guides/deployment/database-migrations)

The Faculty Vercel Preview configuration reviewed contains no `SUPABASE_SECRET_KEY`, `RIZLIFE_PORTAL`, or `RIZLIFE_STAFF_ADMIN_ENABLED`. Its visible Supabase settings are scoped to both Production and Preview, and synthetic staff accounts and a separate hosted Supabase project were not verified. The Student production project also shares Supabase settings across both environments. A preview is pending isolated credentials and synthetic accounts. [Vercel Preview environment variables](https://vercel.com/docs/environment-variables/manage-across-environments)

The hosted retention policy returned `enabled=false`. The Faculty production environment list contained neither a cleanup flag nor a permanent deletion flag. The release leaves these disabled.

## Migration and pilot checklist

1. Review the feature branch and prepare an approved preview with a disposable or approved staging Supabase database. Confirm baseline faculty review views, enrollment, lifecycle, and rewards migrations are in place for complete reporting. A missing reporting dependency can make individual metrics or pages unavailable. A missing or inaccessible Administration migration leaves the existing Faculty login available.
2. Apply [`staff-administration-migration.sql`](../supabase/staff-administration-migration.sql) after the baseline migrations. It adds a grant table and two read functions, with no grant backfill or changes to academic records. Inspect the grants with a privileged SQL connection.
3. A designated database operator may grant pilot access to a verified active faculty profile. Replace the placeholder with the approved profile UUID. The statement inserts at most one grant. Check that it returns the expected ID.

   ```sql
   insert into public.staff_administration_grants (profile_id, capability)
   select id, 'workspace.read'
   from public.profiles
   where id = '<approved faculty profile UUID>'::uuid
     and role = 'teacher' and active
   on conflict do nothing
   returning profile_id;
   ```

4. Set Preview-only `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` for the isolated project. Set `RIZLIFE_PORTAL=faculty` and `RIZLIFE_STAFF_ADMIN_ENABLED=true` only on the Faculty preview. Use the preview origins for `APP_URL` and `STUDENT_PORTAL_URL`. For a Student preview, set `RIZLIFE_PORTAL=student`, configure an authorized test Microsoft identity and allowlisted callback, and leave the Administration flag unset. Leave `RIZLIFE_EVIDENCE_CLEANUP_ENABLED` and `RIZLIFE_PERMANENT_DELETION_ENABLED` unset and leave the database retention policy disabled. Use a protected Preview deployment. Run the smoke tests below with synthetic accounts before considering a production change.
5. Before an approved production release, check the production migration state, verify both production build outputs, and perform the same smoke tests with approved test identities. GitHub `main` currently triggers Vercel deployments. Production migration, pilot grants, merge, and activation require approval.

The disposable database test documents the exact [baseline migration order](../tests/staff-administration.test.mjs). In particular, `faculty-workspace-migration.sql` creates `public.faculty_latest_attempts` before `academic-lifecycle-migration.sql` references it. Verify the view and the applied migration history before proceeding on an existing database.

On an existing database, apply only catalog-confirmed gaps. The relevant order is Faculty workspace reporting and the existing rewards, Storage and Microsoft auth prerequisites → intelligent enrollment → evidence storage safety → academic lifecycle → Administration. The production Administration migration has already been applied. Use this sequence to prepare the isolated preview database.

## Local validation

- All 246 automated tests, syntax checks, and Faculty and Student Vercel production builds passed. Build output contained rewrites for `/admin` and its nested routes.
- The local Vercel build artifacts target Node 22. The hosted projects report Node 26. The protected Preview must validate the configured hosted runtime and real routing.
- The disposable PostgreSQL test applied the baseline and ran the additive migration twice. It verified the default deny, active and revoked grants, database role restrictions, paginated reads, data redaction, and unchanged Faculty review scope.
- Browser tests with synthetic accounts covered all seven Administration views, 320–1440 px layouts, workspace switching without a new login, saved workspace and deep links, Back navigation, and both visible-tab and hidden-tab revocation. Local regression checks cover authentication, classes, enrollment, evidence, and Scholar navigation.
- The Edge test measured three revalidations and zero administrative data refetches or other API requests over 165 simulated seconds in a continuously visible tab. That projects to about 65 small endpoint calls per active tab-hour. Each check uses existing Supabase Auth validation, a profile lookup, and a grant lookup. Hidden tabs skip revalidation. Directory and audit requests return at most 25 rows. Overview and Storage aggregate current data on demand. Large histories and Storage metadata scans should be measured on the isolated Supabase project before wider rollout.
- A local PGlite run used 300 synthetic students across ten sections, about 7,900 submission attempts, 6,000 Storage metadata rows, and 10,000 audit entries. Median of ten warm calls was 240 ms for Overview, 83 ms for Storage, 33 ms for Audit, 6–9 ms for directories and terms, and 3.5 ms for the grant-only SQL function. Measured JSON results were at most 2.2 KB. These measurements exclude HTTP, Supabase Auth, Vercel startup, and actual Storage traffic. Overview and Storage are the most expensive reads and run only when requested.
- Hosted Vercel routing, hosted Supabase permissions and reporting, and real account smoke tests remain pending in an approved environment. Confirm the feature stays off on Student and on the Faculty deployment until the pilot is approved.

## Preview smoke tests

1. Sign in with a synthetic faculty-only account. Verify the switcher is hidden and `/admin` and `/api/admin/session` deny access. Repeat with a signed-out browser, a synthetic student, and an inactive faculty account.
2. Sign in with a synthetic dual-role faculty account. Switch in both directions and reload an Administration deep link. Verify all seven views and compare counts with the seeded records. Check allowed and denied API responses for no-store caching.
3. Revoke the test grant while the page is visible and observe removal of institutional rows within 60 seconds. Repeat while the tab is hidden, and then restore the test grant. Check that the Faculty account, review access, and other grants still work.
4. Exercise classes, shared classes, masterlist import, enrollment, task publishing and reviews in Faculty. Run Student Microsoft sign-in, profile access, evidence submission, Scholar navigation, and a synthetic certificate check. Confirm all tests point to the isolated project before using write actions.

## Future capabilities

Give each future write or export action a separate permission with server and database checks, narrowly scoped inputs, and recorded actor, reason, timestamps, and outcome. Keep distinct permissions for faculty account management, student status changes, academic term configuration, section lifecycle intervention, and storage alert settings. Existing teaching rights stay independent.

Require institutional approval before configuring retention, granting cleanup supervision, or allowing audit exports that contain personal information. Audit export should have its own permission and documented redaction and access limits. Permanent deletion requires a separate institutional decision and a tested recovery and evidence-retention procedure. Keep all of these capabilities out of the first release.

## Revocation and rollback

Revoke individual access through the approved SQL operator procedure. This deletes only the specified access grant. The staff profile and academic records remain intact.

```sql
delete from public.staff_administration_grants
where profile_id = '<faculty profile UUID>'::uuid and capability = 'workspace.read'
returning profile_id;
```

For an immediate pilot rollback, revoke the pilot grants. Remove the feature flag from the next Faculty deployment or roll back to the prior Faculty deployment. Keep the additive database structures for a later pilot. The Student app and existing staff cookies require no migration.
