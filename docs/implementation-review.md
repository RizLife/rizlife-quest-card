# RizLife implementation review

## Existing architecture

Buildless browser application in `public/`, Node HTTP API in `src/server/app.mjs`, Supabase Auth/PostgreSQL/private Storage. HttpOnly session cookies and database profile roles authorize requests. The server uses service-role credentials, so every route must enforce its own scope. Existing class mutations are ownership-scoped. Quest slots are unique within a class (1–24). Returned work creates a new submission attempt.

## Findings and implementation plan

1. Keep authentication, invitations, imports, enrollment, and private uploads. Separate explicit reviewer grants from class ownership. Enforce review access again inside the database transaction.
2. Record immutable decision snapshots and owner notifications atomically. Lock submission attempts to prevent concurrent approval/resubmission conflicts. Keep historical attempts.
3. Page database reads past the default PostgREST row limit; calculate current progress from the latest attempt for each enrolled student/quest pair. Do not treat an unassigned class as completed.
4. Restore All Sections on Overview. Add ownership context, scoped search, teacher/date filters, and reviewer attribution. Keep roster and review pagination and preserve position after decisions.
5. Use compact APC navy/gold faculty styling and a four-chapter, 24-stamp student passport. Retain accessible status labels and reduced-motion support.
6. Validate with existing regression tests, realistic synthetic academic data, and PostgreSQL integration scenarios when a disposable database is supplied. Never seed the configured production database for testing.

## Deployment prerequisites

Apply `supabase/collaborative-review-migration.sql` after existing migrations and before deploying this application. New installs run `schema.sql`, then this migration (and the storage migrations). The application intentionally fails closed if collaborative database objects are missing. No remote schema or production account mutations are performed by the implementation task.

## Implemented improvements

- Explicit, owner-managed reviewer grants; accessible section reads separated from owner mutations. Cross-faculty verification rechecks permission inside the transaction and serializes access revocation with review processing.
- Transactional decisions, append-only audit snapshots, owner notification records, previous-attempt feedback, reviewer attribution in both portals, and atomic duplicate/superseded-attempt rejection. Available historical decisions are backfilled. Audit snapshots survive class/account deletion.
- Draft/published/archived faculty quest states. A four-chapter passport keeps exactly 24 student slots with six verified stamps per milestone. Status is conveyed through text and icons as well as color. Motion respects reduced-motion preferences.
- All Sections Overview and class directory; My Classes/Other Classes; student, section, quest number, task title, faculty and Manila date filtering; roster/review pagination; retained review position and conflict refresh.
- Paged metadata queries and bounded profile filters. Submission evidence and detailed feedback load only when opening a review. Archived quest submissions remain reviewable without affecting published-quest progress. Zero-quest sections do not inherit a broader task count or appear complete.
- Ask Rizal receives scoped aggregate faculty context instead of named student rosters, or the student's own course context. Prompt instructions prohibit invented platform records and fabricated historical citations. An unverified decorative quotation was removed.
- Invitation renewal no longer deletes/recreates a student's account, which previously risked losing records across classes. Invitations that Supabase cannot safely regenerate return an actionable error and preserve the account.
- Patched ExcelJS's transitive UUID dependency using an override; workbook/conditional-formatting round-trip verified. Production dependency audit reports zero vulnerabilities.

## Validation and limits

- Syntax checks cover the native Node entry points, browser scripts and new server modules. The test suite includes application, startup, rendered-markup, workbook and PostgreSQL checks.
- Disposable PostgreSQL tests run the real schema and migration twice, seed the full academic dataset, execute role policies, test unauthorized attempts, verify attribution/notification writes, audit failure rollback, returned-work resubmission, draft visibility, ID forgery protection, and revoked/inactive faculty.
- PGlite provides a single database connection. Competing queued decisions are tested; genuine simultaneous transactions from separate Supabase/PostgreSQL connections still require staging validation. No live Supabase migration, account seeding, email, Storage, or AI-provider request was performed.
- HTTP checks exercise static production assets and unauthenticated API rejection. Render tests exercise faculty all-section/shared/owned states and unpublished quest forms. These do not replace visual browser QA.
- Visual desktop/tablet/mobile QA is incomplete: the in-app browser host was unavailable and automatic approval review rejected using Brave (`Computer Use was not approved to use Brave`). An isolated fixture preview is provided for manual inspection.
- Verification changes use a lightweight, authorized revision cursor every five seconds while the tab is visible. Full workspace metadata refreshes only when that cursor changes. Other changes retain the existing 30-second polling and focus refresh. Same-device authenticated tabs refresh after another user's mutation. This is bounded polling, not push realtime; a Supabase Realtime/SSE rollout is still needed for immediate cross-device delivery.
- Lists paginate in the browser after metadata retrieval. For much larger institutions, move review filtering/pagination and dashboard aggregates into database functions. Auth directory reads are now fully paginated but remain a per-dashboard cost. Date filters use Manila calendar days.
- Classes now have an optional academic-term field and uniqueness per owner, term and name, allowing the same section name to recur in later terms. Imports reject ambiguous class names unless the matching term-specific default is selected. There is no central term administration or rollover workflow. No data-retention/archive policy has been imposed.
- The project has no configured linter or TypeScript compiler, and no production bundler. Syntax checks and runtime tests were run; no lint/type/build result is claimed.

## Initial loading experience

The HTML now contains the initial light-background RizLife lockup, a small SVG
book with a page-turn animation, and a thin gold activity indicator. Critical
styles are inline; no image or JavaScript download is needed to display the
branding. Web font CSS loads without blocking first paint, and application
scripts download with `defer` while preserving their dependency order.

The branding remains during session discovery, then the existing skeletons
appear while role-specific data loads. There is no minimum display duration or
animation-completion gate. The skeleton handoff uses a short opacity transition;
reduced-motion users receive static branding. Startup has bounded network reads,
reload recovery for script failures, retry recovery for temporary API failures,
safe preference access when browser storage is blocked, and a shared session
refresh to avoid competing refresh-token requests. Long imports/uploads keep
their existing request behavior. Hash routing waits for role data to be ready.

Startup tests cover static first-paint markup, failed scripts, session discovery,
unauthenticated versus network-failure behavior, parallel student loading,
premature routing, restricted storage, concurrent session refresh, network
timeouts, slow deferred-script downloads, and long mutation requests. The browser
preview host remained unavailable during this change, so visual QA is unverified.

## Phase 2 engineering report — 2 December 2026

This section supersedes the earlier visual-verification limitation for Phase 2.
The implementation remains native browser JavaScript, the existing Node API, and
Supabase/PostgreSQL. Authentication, institutional branding, the 24 quest slots,
student approval, and class ownership are preserved.

### Critical CSS root causes and repairs

The visibility control used `top:50%` with `transform:translateY(-50%)`.
`.auth-layout button:disabled` then set `transform:none`, moving the eye down by
half its height during submission. The shared password control now uses a grid:
input and visibility button share one row, and the button centers its SVG without
depending on a transform. Login, registration, and invitation password setup use
the same control. Browser tests measure both axes while submissions are pending.

The enterprise primary button initially paired a gold background with navy text.
`workspace.css` subsequently replaced only the faculty background with navy,
leaving the navy foreground inherited. `components.css` now declares complete
background/foreground/border pairs for navy, gold, secondary, destructive, disabled,
hover and pressed variants. Icons inherit the foreground. Shared loading actions
reserve the original label's dimensions and overlay an accessible loading label,
so changing text and adding a spinner do not resize the action.

### Authentication and visual refinement

The three-step flow remains intact. Its numbered markers and connecting lines are
centered and evenly distributed; the compact mobile progress representation is
retained. Class enrollment copy is shorter, and redundant email helper text is
removed. Account-security spacing is tighter while review/edit actions and the
teacher approval explanation remain visible. The original Rizal artwork is larger,
keeps its proportions, and anchors at the bottom of the desktop branding panel.
It remains hidden on narrow screens. No password or registration data is persisted
to browser storage.

### Faculty architecture and permissions

`public/faculty-pages.js` owns the paged faculty screens, shared access/term/section
controls, searchable section combobox, request cancellation, debounced searches,
and bounded page cache. Existing rendering entry points dispatch to these screens
when the API returns `serverPaged`; legacy response rendering remains compatible.
`src/server/workspace.mjs` validates request parameters and calls the service-only
`faculty_workspace` database function. The authenticated profile determines the
actor; client-supplied actor IDs, role flags, and ownership flags are never trusted.

The existing explicit `section_reviewers` grants remain the authorization boundary.
An active faculty profile alone does not confer access to all classes. An owner
grants another verified, provisioned RizLife faculty member review access under
Class settings. This supports library review without making every teacher a class
administrator or assuming an institution-wide/course-wide grant that does not
exist in the schema.

| Operation | Class owner | Explicitly authorized reviewer |
| --- | --- | --- |
| Read the class, student progress and quest instructions | Yes | Yes |
| Search, inspect evidence, approve, return and give feedback | Yes | Yes |
| Read review history and actual reviewer attribution | Yes | Yes |
| Create/edit/publish/archive quests | Yes | No |
| Manage codes, roster, enrollment requests or class settings | Yes | No |
| Delete the class through the existing confirmed workflow | Yes | No |
| Grant or revoke another teacher's review access | Yes | No |

No existing RLS policy, anonymous permission, or administrative grant is broadened.
The new views and RPC are unavailable to `anon` and `authenticated` database roles.
Only the server service role can invoke the RPC, which checks the active faculty
profile and authorized class IDs again. Student email is omitted for shared-class
directory results. An unrelated class ID is rejected, and a student cannot invoke
the faculty workspace function. No unrelated course access is inferred.

### Review accountability and notifications

The existing `review_submission` transaction still locks the student/quest pair and
submission, checks enrollment and permission, validates the current attempt, and
writes its decision and owner notification atomically. Its conflict response now
explains that another faculty member has reviewed the work and asks for a refresh.
The UI cannot silently overwrite that decision.

The new audit trigger snapshots the verified reviewer display name, assigned owner
display name, and attempt number in the same transaction. Existing historical
strings are not rewritten. Review details identify assigned faculty, actual
reviewer, decision, timestamp, attempt, feedback, and cross-section review status.
History loads 20 attempts at a time. Lists contain metadata only; evidence is signed
and opened through the existing authorized detail endpoint. Student-facing feedback
prefers the recorded reviewer snapshot over a later profile rename.

Existing owner notifications remain one per cross-section event; no email, push
delivery, or new real-time service is promised. The existing five-second revision
cursor and thirty-second workspace refresh remain in use. Refreshes reject stale
scope responses and invalidate cached page results after actual changes. The cursor
tracks the full authorized set consistently even when the screen is scoped to one
section. Ask Rizal receives authorized aggregates for the selected scope and term,
and receives no cross-section evidence or private student directory data.

### Verified faculty display names

Existing full names remain the canonical identity; extra name-part columns are not
needed to preserve legitimate international names. The additive `professional_title`
and `title_verified_at` fields permit a verified institutional designation. SQL and
server utilities normalize spacing and avoid repeating an existing prefix. If no
verified title exists, they use the full name without inventing a designation.
Only administrative provisioning supports `--verified-title`; the authenticated
profile update API continues to update the permitted name field only. Teacher
self-registration and self-assigned credential fields are not introduced. Current
owner names, login/sidebar names, reviewer lists, student class teacher names,
history and notifications use the formatter or historical snapshot as appropriate.

### Overview, review desk, classes and quests

The overview now uses a functional Faculty overview heading, meaningful scoped
metrics, a bounded sortable section summary, the oldest five pending submissions,
and recorded recent activity. The review desk has one interactive status control
set, synchronized static summary counts, server-side search by student/ID/section/
quest/faculty, assigned-faculty and Manila date filters, stable sorting, and pages
of 20 results. Filters and position survive opening/closing a review.

The class navigation table shows eight classes per page; the student directory
uses server-side search, status/sort controls and 25 enrollment records per page.
The selected class identifies its owner, recorded term and access level. Frequent
owner actions remain prominent; codes, review grants and destructive settings are
grouped in Class settings. The existing deletion confirmation accurately warns of
its consequences; no new cascading deletion or automatic term cleanup is added.

The Quest Card retains all 24 slots. Assigned slots expose titles and publication
state rather than hiding essential information behind hover. Pending counts come
from current attempts. Shared faculty receive a deliberate read-only card/list
with instructions and evidence requirements, without editing controls. Both views
use the same task data and publication/search filters. Grids use four, three or two
columns according to available width.

Metrics are defined as follows:

- Enrolled students: unique active student IDs across the selected scope.
- Published assignment denominator: each eligible active enrollment times its
  section's published quests. A student in two sections has both sets of assignments.
- Quest completion: approved latest attempts for those published assignments divided
  by the denominator. A missing denominator displays a dash and an explanation.
- Completed students: students with at least one assignment and every scoped
  published assignment approved.
- Pending/approved/returned submissions: latest attempts in authorized classes;
  review records for archived quests remain available. Approved-submission counts
  are therefore distinct from published-assignment completion.

### Performance, responsive behavior and accessibility

Dashboard startup no longer downloads all authorized students and attempts or
enumerates Supabase Auth accounts. The new metadata views and SQL aggregates return
a summary, five queue records, eight recent records, and bounded notifications.
Review/directory queries filter, sort, count and paginate in PostgreSQL. A
quest/student/latest-attempt index complements the existing student/quest index.
Profile joins avoid per-result name queries. Client searches debounce for 250ms;
superseded reads are aborted and late responses are discarded. Page caches hold
only the active result page for each workspace and are cleared on scope changes,
mutations, relevant refreshes and logout. Task retrieval uses the latest-attempt
view and counts only active student enrollments.

Tables scroll inside explicitly focusable containers on narrow screens. Header
actions and filters wrap, controls have 44px targets, and the searchable section
combobox supports filtering, arrows, Enter, Escape, focus dismissal, selected-state
announcements and empty matches. Focus indicators, status text, semantic tables,
error/retry states and reduced-motion behavior are retained or improved. The
assistant occupies a reserved desktop rail and a separate mobile header position
without covering the institutional branding. Dates display in Asia/Manila to match
date-range filtering. These checks support WCAG AA practices; they are not a claim
of full screen-reader or WCAG 2.2 certification.

### Migration and deployment requirements

1. Back up and test against a staging Supabase project with the existing migrations,
   including `collaborative-review-migration.sql`, already installed.
2. Run `supabase/faculty-workspace-migration.sql`. It is transactional and safely
   rerunnable. It adds profile/audit columns, private metadata views, formatter and
   scoped read functions, an audit enrichment trigger, and one query index. It does
   not delete or relabel historical academic data or guess academic terms.
3. Deploy the updated Node server and public assets together after the migration.
   If PostgREST's schema cache needs a refresh, an administrator can issue
   `NOTIFY pgrst, 'reload schema';`. Missing RPC installation produces a clear 503
   rather than falling back to unrestricted or fabricated data.
4. Grant review access through the owning teacher's Class settings and provision
   any verified titles through the administrator workflow.
5. Smoke-test real faculty/student accounts, pending approval, shared evidence,
   concurrent decisions, Supabase cookies and private Storage in staging.

No new application dependency, environment variable, production schema operation,
deployment, or GitHub push was performed. Runtime still requires Node 22+ and the
existing Supabase URL, publishable key and server secret. Browser QA optionally uses
an already installed Playwright module and Chromium executable. The loopback preview
does not load `.env` and contains synthetic records only; it must not be deployed.

### Files and verification

New files: `public/components.css`, `public/faculty-pages.css`,
`public/faculty-pages.js`, `src/server/workspace.mjs`, `src/server/faculty-name.mjs`,
`supabase/faculty-workspace-migration.sql`, `scripts/check-faculty-browser.mjs`, and
`tests/faculty-workspace.test.mjs`.

Updated files: `public/app.js`, `public/auth.css`, `public/faculty-workspace.js`,
`public/index.html`, `public/live-sync.js`, `scripts/check-auth-browser.mjs`,
`scripts/create-user.mjs`, `scripts/preview-workspace.mjs`, `src/server/app.mjs`,
`src/server/auth.mjs`, `src/server/faculty.mjs`, `package.json`, `README.md`, this
report, and the affected collaboration, migration, startup, mutation and dashboard
test harnesses.

The updated test harness paths are `tests/collaborative-workspace.test.mjs`,
`tests/database-collaboration.test.mjs`, `tests/initialization.test.mjs`,
`tests/mutation-updates.test.mjs`, and `tests/teacher-dashboard.test.mjs`.

Executed validation includes `npm run check`, `npm test`,
`node scripts/check-auth-browser.mjs`, `node scripts/check-faculty-browser.mjs`, and
`git diff --check`. The full regression suite passed 98 tests, including disposable
PostgreSQL coverage with 10 faculty, 20 sections, 600 students, 480 quests and 14,400
attempts. The new migration is tested twice; tests cover explicit grants, denied
student/unrelated access, bounded results, search/pagination, multi-term scoping,
duplicate-enrollment counting, concurrency, rollback, title permissions and immutable
historical reviewer attribution. Authentication browser checks passed 22 grouped
checks, including eye alignment during pending requests. Faculty QA covers all four
pages in 20 grouped browser checks. It exercises
320, 375, 390, 768, 1024, 1280, 1366, 1440 and 1920px, plus scope and keyboard
interactions, network retry, reviewer attribution, loading dimensions and contrast.
Screenshots/results are local ignored artifacts under `.openai/auth-qa/` and
`.openai/faculty-qa/`. Earlier browser test failures revealed small touch targets and
loading-width movement, which were repaired and rechecked; selector/fixture issues
were corrected without weakening the assertions.

There is no separate lint, TypeScript or bundling/build command in this buildless
repository. Live Supabase authentication, Storage delivery, real approval accounts,
OpenRouter responses, deployed PostgREST query plans and production performance
remain unverified because credentials/services were not provided. Browser layout
checks use installed fallback fonts when external font requests are unavailable.
Recommended next steps are the staging migration/smoke tests above and manual
screen-reader and institutional acceptance testing before production deployment.

## Deployment compatibility correction — 2 December 2026

The application was deployed before `faculty_workspace` was installed in Supabase.
The missing-function response was converted into a 503, blocking faculty startup.
This was a release compatibility error. Code inspection also found profile-only
column names incorrectly selected from `sections`; these would fail even after
the migration. Those section projections now use actual section columns, and
optional faculty title/audit fields no longer require explicit new-column selects.

The API now uses a compatibility reader only for a specifically missing workspace
RPC (`PGRST202` / `42883`). It authenticates the faculty profile, resolves owned and
explicitly granted sections, reads real enrollment/quest/attempt metadata, computes
the same summaries, and filters/paginates results before returning them. A missing
delegation table grants no shared access. Permission failures, invalid sessions,
network errors and other database errors never trigger a permissive fallback.
Review writes still use the existing protected transactional review workflow.
Missing optional metadata or the new latest-attempt view has a scoped read fallback;
no authentication response, class, student, approval or review result is fabricated.

This supersedes the earlier claim that the new read RPC must be installed for the
workspace to load. Its migration remains recommended for database-side aggregation,
performance and verified title provisioning. The compatibility reader temporarily
aggregates authorized metadata in Node, so the optimized migration should still be
installed through the documented staging process. It takes over automatically;
missing-function results are not cached. No production migration was run here.

New PostgreSQL regression tests execute the compatibility reader against the real
pre-Phase-2 schema, with no title/audit additions, latest-attempt view or workspace
RPC. They cover summary startup, section selection, search, pagination, email
redaction, role/grant restrictions, absent delegation tables, valid SQL projections,
and automatic transition to the optimized RPC after migration installation.

Hotfix verification: `npm run check`, `npm test` (106 passed, 0 failed), and
`git diff --check` passed. The older-schema coverage uses disposable PostgreSQL
and executes real SQL projections; it does not depend on synthetic API success
responses. The production signed-in session remains unavailable to this runtime.
