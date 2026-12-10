# Intelligent Enrollment — local implementation review

Date: 6 December 2026. Scope: approved Phase 0 and Phase 1.

**Local review build only. No production migration, commit, push, deployment, account deletion, subscription change or evidence cleanup was performed.** Production functionality has not been verified against live Supabase. The browser records and screenshots below are illustrative fixtures.

## Completed behavior

- Rejection updates only the selected section request. It preserves authentication accounts, profiles, other memberships, submissions, review histories, rewards and certificates.
- Active students use **My Classes → Join another class** to request another section. The invitation code creates a pending request, with no immediate membership or academic access.
- Class owners use **Classes → My classes → section → Requests** for individual review or **Approve All Eligible**. Eligible students are selected by default; deselected students stay pending. Unmatched students, discrepancies and conflicting/unverified identities are excluded from bulk approval.
- An owner can individually approve a verified institutional identity outside the masterlist after documenting the verification in an 8–500 character note. Unverified or conflicting identities remain blocked, including during individual review.
- Decisions, profile activation, membership insertion and decision audit records commit together. Section locks, request-status checks, masterlist revisions and actor-bound idempotency keys prevent partial or duplicate decisions. Enrollment removal uses the same section lock and preserves academic records.
- **Classes → My classes → section → Masterlist → Import masterlist** accepts CSV/XLSX with automatic worksheet, header, email, optional name/ID and section detection. Faculty can select another worksheet, header, column or section. Preview distinguishes valid, duplicate, invalid, excluded, new and existing records. All occurrences of a duplicated email are excluded, including otherwise identical rows.
- Email matching uses normalized, exact, server-verified Microsoft provider identity, linked tenant/subject and confirmed institutional email. Editable request email is never an eligibility authority. Names and IDs are optional supporting fields. Reordered names and omitted middle initials are tolerated; substantive discrepancies require individual review. Email matching is never fuzzy.
- Masterlist confirmation reparses the original upload and selections on the server, checks the preview digest and expected revision, then replaces only that section’s matching list. Original spreadsheets are never persisted. Existing enrollments remain intact.
- Owner-only request and masterlist lists have search, accurate totals, loading/error/empty states and pagination. Bulk review exposes all requests through batches of at most 500; each confirmation is one atomic transaction. Selecting another batch leaves the previous selection pending.
- The legacy manual student-creation/enrollment API now directs faculty to verified requests instead of creating an account or inserting a membership. Legacy approval URLs use the same transactional decision RPC. Existing invitation acceptance cannot create a new enrollment. Browser table grants still prevent direct membership writes.
- Visible workspaces share a background refresh coordinator. Review cursors check every 10 seconds while active and 60 seconds after two minutes of inactivity. Metadata fallback is 60/180 seconds. Hidden/offline pages pause polling. Focus/online signals coalesce, overlapping full refreshes share a promise, and signed URL renewal alone does not redraw the page. Enrollment searches abort stale responses and account changes clear their cache.

The original 24 quests, frame milestones, evidence compression, rewards, on-demand certificate generation, template versions and private QR defaults are preserved. No Scholar Passport, term scheduler, archival job or evidence retention/deletion job was introduced.

## Navigation

| View | Path |
|---|---|
| Faculty requests | `/classes/my-classes/<section-id>?panel=requests` |
| Bulk confirmation | Requests → Approve All Eligible |
| Masterlist preview | `/classes/my-classes/<section-id>?panel=masterlist` → Import masterlist |
| Student request status | Student Portal → My Classes (`/classes`) |

The Students tab retains the existing roster and review navigation. Shared-class readers/reviewers have no enrollment management controls. Requests and Masterlist are owner-only on both API and database boundaries. Student first-registration pending status remains in the existing Microsoft setup screen with its **Check approval status** action.

## Exact migration and affected data

Apply **only after explicit production approval**: [`supabase/intelligent-enrollment-migration.sql`](../supabase/intelligent-enrollment-migration.sql).

Prerequisite: the existing base schema and `student-microsoft-auth-migration.sql` are already installed. Other previously deployed academic/reward migrations remain in place.

| Operation | Detail |
|---|---|
| Existing request table | Drop the legacy global `student_id` and `email` unique constraints. Add unique `(section_id, student_id)`, a student/status/date lookup index, and `updated_at` with a migration-time default for existing rows. |
| New tables | `section_masterlists`, `section_masterlist_entries`, `enrollment_operations`, `enrollment_audit`. |
| New functions | `enrollment_verified_email`, `enrollment_match`, `enrollment_workspace`, `enrollment_import`, `enrollment_decide`, `enrollment_join`, `enrollment_preview_counts`, `enrollment_remove`, `enrollment_request_audit`. |
| Trigger | Request insertion/reapplication appends a request audit event, covering existing Microsoft registration as well as additional-class requests. Historical events are not fabricated. |
| Security | New tables have RLS and no public/anon/authenticated grants. Mutating and workspace RPCs execute only for `service_role`; every exposed RPC independently checks the active owner or verified student identity. Existing academic/storage RLS is preserved. |
| Schema cache | `NOTIFY pgrst, 'reload schema'`, inside the migration transaction. |

Migration DDL preserves existing request IDs, memberships, profiles, auth records, quests, submissions, evidence, reviews and reward/certificate tables. It does not modify Storage or create cron jobs. Current masterlist rows are replaced only when the owner later confirms an import. Audits survive class deletion with a section-name snapshot and nullable section FK.

No academic backfill is required. Existing students keep their memberships. Existing pending requests start as missing-masterlist or unverified until the owner imports the official list and the student has a verified Microsoft association. Old password-only accounts need Microsoft sign-in before new approval. Optional IDs in an import do not remove the existing profile setup requirements.

## Validation evidence

Final result: **228 tests passed, 0 failures**, in 78.3 seconds. Both local production builds passed (faculty 22.2 seconds; student 24.0 seconds). Syntax checks and the listed browser checks passed. Commands and raw local results are under `.openai/enrollment/` (ignored, not deployed).

- Full automated suite: `node --test --test-concurrency=1 tests/*.test.mjs` → `tests-final.log`.
- Existing syntax checks and new enrollment checks: `npm run check` → `check-final.log`.
- Disposable PostgreSQL via PGlite: migration applied twice; legacy memberships, verified evidence and accounts preserved; actual Microsoft first-registration setup exercised; role/owner denial; forged identity/request email; duplicate account associations; missing/changed masterlists; individual exception notes; transactional rollback; replayed operations; additional-section requests; non-destructive rejection; a 500-student transaction and competing queued approvals tested.
- PGlite uses a single database backend. Concurrent JavaScript requests are queued, so the tests establish replay/stale-state behavior but do not constitute independent PostgreSQL-session lock stress testing. A disposable/staging multi-connection test remains a production rollout gate.
- Browser checks use the real frontend against loopback fixtures. Import parsing in the fixture uses the production parser. Tests cover import confirmation, manual section selection, bulk deselection, individual verification notes, failed-save retry, busy modal/Escape lock, shared-class navigation restrictions, URL refresh and student pending/join states. Widths: 375, 768, 1366 and 1920px. No horizontal overflow or browser errors in tested flows.
- Existing Classes browser checks pass for owned/shared rosters, student review links and breadcrumbs. Existing scholar navigation checks pass at 320, 375, 768 and 1440px, including certificate/reward workspaces.
- Both portal production builds use the real Vercel local Build Output API with `RIZLIFE_PORTAL=faculty` and `student`. No production credentials are copied into those build folders. See `build-results.json` and per-build `build.log`.

## Performance and Free Plan impact

| Local measurement | Before | After |
|---|---:|---:|
| Unchanged student Overview, ten active minutes, virtual clock and mocked API | 180 requests | 80 requests (55.6% fewer) |
| Same scenario, user becomes idle | 180 requests | 28 requests (84.4% fewer) |
| Hidden workspace | 0 requests | 0 requests |
| 500 selected approvals | Legacy individual API calls with multiple writes per student | One transactional decision RPC |

These polling measurements exclude initial page load and other dedicated workspaces. They do not claim equivalent production bandwidth or billing savings. The 500-decision focused PGlite run took approximately 0.57 seconds on this machine; earlier contended runs took approximately 2.7–3.4 seconds. Live Supabase latency and current project consumption were not measured in this iteration.

Imports use one owner lookup and one aggregate preview RPC, rather than a query for every email. Confirmation reparses the upload and performs one transactional import RPC. A bulk preview uses up to five 100-row pages; confirmation has no per-student HTTP loop. Eligibility helpers make indexed user/identity/masterlist lookups; the defensive normalized-auth-email collision check should be profiled with larger institutional datasets before expanding batch limits.

Limits: 2 MB uploaded file, 20 MB aggregate ZIP expansion, 8 MB per ZIP entry, 100 columns, 10 worksheets, 5,000 data rows, 100 distinct section labels and 500 decisions per transaction. Unsupported/encrypted containers, malformed ZIPs and forged expansion lengths are rejected. CSV input is UTF-8 text. Formulas/macros are not executed. SheetJS CE 0.20.3 is the single added production dependency, pinned to the official release with lockfile integrity; the older npm-registry release is not used. [Official installation reference](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/).

There is no added Realtime connection, permanent spreadsheet object, duplicated academic result or pre-generated PDF. As an estimate, one 250-byte masterlist row and three 600-byte request/operation/audit records per student imply about 0.2/0.6/1.0/2.1 MB of logical additional data for 100/300/500/1,000 students, before indexes, PostgreSQL overhead, repeated applications and multiple sections. This is a planning estimate, not measured Supabase usage. Audit and idempotency history will accumulate over time. Image evidence remains a larger storage risk; no retention deletion is enabled or assumed.

## Configuration and safe rollout

No new required secret or paid service. Retain existing Supabase, portal and Microsoft settings. Keep `STUDENT_PORTAL_URL` on faculty pointed at the institution’s actual student origin (`https://rizlife-quest-card.vercel.app` in the current deployment). Keep public certificate verification disabled under its existing policy.

Optional safety switch: **`ENROLLMENT_WRITES_ENABLED=false`** rejects imports, faculty decisions, additional-class joins and enrollment removals. Existing classes and records stay readable. First-time Microsoft setup may still create a pending profile/request through the existing setup flow; it cannot grant class membership.

Recommended order after approval:

1. Schedule a short faculty enrollment-management pause and let existing approval requests drain. Capture a secure logical backup of affected tables/schema outside the repository and test the restoration procedure in a disposable environment. Record current auth/profile/membership/submission/certificate counts. Do not assume Free Plan point-in-time recovery is available.
2. Deploy the reviewed code to both existing projects with `ENROLLMENT_WRITES_ENABLED=false`. This prevents the old destructive rejection/direct enrollment handlers being used during the schema transition. Verify ordinary sign-in and existing classes remain available.
3. Check the prerequisite Microsoft identity helper and binding tables. Run the exact new SQL file once, in full, in the correct Supabase project. A migration error rolls back the transaction. A rerun is supported. Confirm schema-cache reload; “Success. No rows returned” alone does not verify the application flow.
4. Verify table columns/indexes, new function signatures and grants. For example, `has_function_privilege('authenticated','public.enrollment_decide(uuid,bigint,bigint[],text,bigint,uuid,text)','EXECUTE')` and `has_table_privilege('authenticated','public.section_masterlist_entries','SELECT')` must both be false. Verify service-role execution and active-owner rejection through the API, not a browser-supplied actor UUID.
5. In an isolated/staging section, use two independent connections to race approval/rejection, repeat a request key and replace a masterlist between preview/confirm. Confirm exactly one final membership/decision and complete rollback on failure. These checks must pass before production writes are enabled.
6. Remove the false switch (or set `true`) in both projects and redeploy the same reviewed build. No migration should be run from a web request.
7. Perform the smoke tests below. Compare baseline counts and inspect query latency, database size and function error logs. Resume enrollment management only after the owner/student checks pass.

If staging is available, perform steps 2–5 there first. This document authorizes no live action; each production migration/deployment still needs the user’s explicit approval.

## Post-rollout smoke tests

1. Existing faculty password sign-in and student Microsoft sign-in still work. An existing student retains all classes, submissions, milestones, equipped frame and issued certificates. Public QR remains closed by default.
2. Import an institution-approved test masterlist into one owned section. Check worksheet/header choices, case/whitespace normalization, invalid/duplicate exclusions, optional names/IDs, section filter and revision change. Confirm no memberships were added by importing.
3. A student already enrolled elsewhere enters this section’s code. Verify pending status, no section membership and no access to its quests before approval.
4. Open Requests. Eligible students are selected; unselect one. Confirm once. Only selected eligible requests become memberships. The unselected student remains pending.
5. Review an unmatched student individually with a verification note. Reject a different request. Verify neither operation touches another section or deletes an account/evidence/certificate.
6. Attempt management as another faculty member, an authorized shared reviewer, a student and an anonymous user. Verify denial by the server and absence of browser table/RPC privileges.
7. Change the masterlist after opening approval. The stale confirmation must return 409 and make no membership changes. Repeat a successful operation key; it must return its existing result without new audit/membership rows.
8. Refresh URLs, search rapidly, simulate a failed save, test 375px/landscape/keyboard focus and confirm disabled controls while saving. Change tabs/accounts and verify stale private data is cleared.
9. Recheck existing quest submission/review, reward collection/equipping, certificate eligibility/issuance/download/revocation and private QR verification.

## Recovery and remaining limits

- If the migration fails, PostgreSQL rolls it back. Fix the prerequisite/schema issue and rerun the complete file. Do not manually apply half of it.
- If a post-rollout defect appears, set `ENROLLMENT_WRITES_ENABLED=false`, redeploy the reviewed code, preserve the new tables/audits and investigate. Existing memberships and academic data remain readable.
- **Do not roll back to the old rejection or direct-join handlers.** The old global request unique constraints cannot safely be restored once one student has requests in multiple sections. Prefer a forward fix. Any down migration or data restore needs a reviewed reconciliation plan; none is automatically executed.
- A declined first-registration request remains in the existing contact-your-teacher setup screen. An owner reconsideration/reopen UI is outside this iteration; administrators should use a separately authorized, audited correction procedure rather than deleting the student account. Active students can submit a new request after a declined additional-class request by using the code again.
- Matching is deliberately conservative where IDs or substantive names disagree. Faculty verify exceptions individually. Common separate first/middle/last-name headers are combined automatically, with an optional override; no AI or fuzzy email matching is used.
- Import previews are paginated in 100-row slices and reparse the bounded upload when preview selections/pages change. This avoids storing raw files or preview staging rows; unusually large imports cost additional short-lived CPU and upload bandwidth.
- Audit/idempotency history currently has no automatic pruning policy. Real multi-session lock testing, production Microsoft consent, actual Supabase usage and production mobile smoke tests remain release gates. Local fixtures are not live verification.

## Phase 2 preparation and decisions

Enrollment data is section-specific and uses stable section IDs, so canonical year/term references and future archival can be added without rebinding student identities or overwriting prior memberships. The current `academic_term` display value remains unchanged.

The next proposal should add canonical academic years/terms with a reviewed mapping of existing free-text terms, separate academic lifecycle (`active → grace → archived`) from cleanup operational status, and use a configurable **seven-day academic grace period**. Evidence retention remains unconfigured/disabled until institutional approval; it must not silently inherit the grace period. Future historical result snapshots must retain the finalized existing 24 quest results per course attempt while keeping archived attempts out of current rankings. Existing earned rewards and issued certificate versions remain immutable historical references.

Before Phase 2, obtain institutional decisions on term ownership, authoritative dates/time zone, deadline extensions, archive visibility, retention/legal holds, restoration and backup ownership. Permanent deletion and scheduled cleanup require separate approval and safeguard testing. Supabase Free capacity should be reviewed against measured evidence storage, bandwidth and history growth; this release does not promise indefinite free-tier capacity.

## File map

### Faculty section transfers

Class owners can use **Classes → My classes → section → student → Edit section**, either from the roster or student review page. The student review dialog also exposes the action for owned sections. The editor shows the current section, compatible destinations, reasons for disabled destinations, an optional correction reason, and the ten most recent section changes visible to the owner. Shared review access alone does not grant enrollment management: the faculty member must own both sections.

Transfers are limited to open sections in the same academic term with identical quest slots, titles, instructions, requirements, evidence policies, and publication states. This prevents awarding existing work toward a different assignment. The destination must not already contain membership or work for that student. Closed sections, retired/inactive students, and applicable academic holds block the move. Transferring between different faculty owners or nonmatching course assignments requires a separately defined authorization/credit-mapping workflow and is not offered by this action.

`supabase/student-section-transfer-migration.sql` must be applied after `single-current-class-migration.sql` and `scholar-ranking-completion-migration.sql`, including their prerequisites. Test it in staging before applying it to the hosted app's database. It adds private audit and submission-mapping tables and server-only RPCs. Existing data is not moved when the migration runs. Deploy the matching server and client changes after the migration; an older database returns an explicit setup message. `ENROLLMENT_WRITES_ENABLED=false` also pauses transfers.

Saving locks and rechecks both sections and the student, then updates the actual `section_students` row and maps all attempts to equivalent destination quests in one transaction. Submission IDs, evidence paths/content, statuses, feedback, reviewer attribution, submitted/reviewed times, and the original enrollment timestamp stay intact. The database verifies identical verified points, assignment count, and qualifying completion time before commit. Existing review events, unlocked awards, and issued certificate snapshots remain historical records of their original section; transfers do not reissue certificates. Retained image reuse is allowed only through recorded transferred submissions belonging to the same student and current quest. No Storage object is copied or deleted.

Each transfer records the server-derived faculty ID/name, student ID, both section IDs/names, database time, optional reason, request key, and an old/new quest mapping for every moved submission. It also appends `section_transferred` to `enrollment_audit`. Browser roles cannot read/write these tables or invoke the mutation RPC. Repeated identical request keys return the original result; conflicting keys or stale source memberships fail. An audit or preservation failure rolls back the whole move. Incorrect transfers can be traced in **Edit section → Recent section changes** and corrected with another compatible transfer, which creates another audit record.

The initiating view clears roster, student-review and leaderboard caches and reloads data after success; existing change notifications and visible-tab polling refresh other sessions. Section and Overall rankings derive from the new membership and unchanged qualifying attempts, so the student is not counted in both sections.

Verification uses disposable PostgreSQL with the actual enrollment, lifecycle, evidence, and ranking migrations, plus HTTP and dialog tests. Coverage includes rerunning the migration, permissions, duplicate memberships, conflicting work, term mismatches, holds, transaction rollback on audit failure, preserved attempt history and image evidence, unchanged score and tie-break time, destination rankings, idempotent retries, subsequent transfers, and post-transfer review. Production Supabase and multi-connection concurrency still require staging verification.

### Existing enrollment files

| Files | Purpose |
|---|---|
| `supabase/intelligent-enrollment-migration.sql` | Section requests, private masterlists, transactions, owner/identity validation, idempotency and audit. |
| `src/server/enrollment.mjs`, `src/server/masterlist.mjs` | Authorized endpoints, bounded parsing, detection, preview and confirmation. |
| `src/server/app.mjs` | Route integration, safe legacy decisions/join/removal, obsolete direct enrollment removal, student request status. |
| `public/enrollment-workspace.js`, `.css` | Integrated management tabs, responsive previews and confirmation controls. |
| `public/class-flow.js`, `public/portal-loader.js`, `public/index.html` | Classes navigation, script and stylesheet loading. |
| `public/app.js` | Student pending statuses/additional-class form, busy dialog protection, legacy panel compatibility. |
| `public/live-sync.js`, `public/review-sync.js`, `public/leaderboard.js` | Shared visibility-aware refresh scheduling and deduplication. |
| `package.json`, `package-lock.json` | Pinned server-side spreadsheet dependency and validation commands. |
| `tests/enrollment.test.mjs`, `tests/polling-budget.test.mjs` | Disposable database/security/parser/API tests and measured refresh budget. |
| `tests/class-members.test.mjs`, `tests/join-codes.test.mjs` | Update existing assertions for approved additional-class behavior and removed legacy helper. |
| `scripts/check-enrollment-browser.mjs`, `scripts/build-enrollment-local.mjs` | Repeatable local browser checks/screenshots and isolated local builds. |
| This report | Review evidence and rollout and recovery instructions. |
