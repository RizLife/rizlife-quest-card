# RizLife implementation review

## Authentication composition refinement

The shared form group is now capped at 420px for login and 480px for registration,
with horizontal auto margins on tablet as well as desktop. At desktop heights of
700px or more, asymmetric panel padding places the group approximately eight
pixels below geometric center; smaller heights keep balanced padding and natural
scrolling. No transforms or clipped containers are used to force alignment.

The existing Rizal PNG is unchanged. Its grid column scales by both viewport
height and width, aligns the image to the bottom-right, and meets the panel's
bottom edge. Removing the inner 640px width cap lets the artwork occupy the
branding panel's right side on large screens; the headline retains a readable
width. Course information is a separate footer column, so it cannot overlap the
image. An inline-image baseline gap that caused seven pixels of overflow after
bottom anchoring was fixed with `display:block`. The navy background is now flat;
brand and sign-in descriptions are shorter and consistent across both forms.

Validation: 120 automated tests and syntax checks pass. The isolated Edge auth
suite passes 30 checks across five auth screens and 16 viewport sizes, including
all requested sizes and 1366x650. Assertions cover single-screen laptop login,
horizontal/optical form alignment, bottom anchoring, text/image separation,
44px controls, validation, password visibility, pending requests, 200% text scaling
and a keyboard-sized reduced mobile viewport. Desktop, laptop, tablet and mobile
screenshots were captured under `.openai/auth-refinement` and visually inspected.

Authentication/security logic and the faculty-only AI boundary are unchanged.
Native device keyboards, native browser zoom and other browser engines remain
unverified. No production build, lint or type-check command exists in this
buildless JavaScript repository. No dependencies or database changes were added.

## December 2 platform responsiveness and faculty-only AI audit

Changes retain the pending height-aware authentication refactor. Authentication
overflow came from cumulative branding spacing, a 380px illustration and separate
viewport minimums. Dynamic viewport sizing and height breakpoints now fit normal
laptop login screens while allowing natural scrolling for small screens/errors.

The student assistant previously rendered in the shared shell, and the API accepted
both roles. Student widgets/actions now return immediately. The assistant API
requires an active teacher before reading the body, assembling context or invoking
OpenRouter. Student context-building and obsolete local assistant replies were
removed. In-flight AI replies are ignored after an account switch; sign-out clears
the sending flag. Faculty requests retain the existing context and provider.

`public/adaptive.css` supplies shared control targets, focus scroll margins, long
text wrapping, dynamic-height dialogs, contained tables, and student-specific
mobile layouts. It preserves the desktop design and semantic hidden fields.
Rendered testing found invisible evidence radio/file inputs spanning the viewport
because their containing labels were not positioned. Inputs are now contained;
radio and upload keyboard focus remains visible. Quest stamp states previously
inherited white text on pale backgrounds and truncated labels. Dark state text and
wrapped labels fix both. Student hero spacing, portrait scale, decorative effects
and progress copy are more restrained. Student navigation remains available;
faculty tables use intentional horizontal scrolling within their own containers.

Validation on isolated synthetic fixtures in headless Microsoft Edge:

- 120 automated tests pass, including the real authorizer and assistant route
  exercised against anonymous, student, inactive faculty and active faculty cases.
  Denied cases do not read request bodies or call the provider stub.
- 29 authentication browser checks pass, including all requested dimensions,
  additional short/landscape sizes, validation, pending states, keyboard navigation,
  visibility controls, contrast, 200% text scaling and reduced mobile viewport height.
- 26 portal viewport groups pass: both roles at the 12 requested sizes plus
  844x390 landscape. Student overview, quests, submissions, classes, quest details,
  long instructions and image controls are exercised; faculty overview, reviews,
  classes and selected-section quest management are exercised. Profile dialogs are
  checked at every size. No page errors or clipped controls outside intentional
  table scrollers were detected. Student AI is absent and faculty AI remains visible.
- Screenshots under ignored `.openai/platform-qa` and `.openai/auth-qa` were inspected
  for mobile Quest Card contrast/wrapping, student overview, faculty classes and
  laptop authentication. No production data or credentials were used.
- Syntax checks and whitespace checks pass. This buildless JavaScript repository
  has no production build, lint or TypeScript command; those results are not claimed.

Limitations: testing uses fixture data and stubbed authorization/provider calls,
not live Supabase logins or paid OpenRouter requests. Native mobile keyboard behavior
and native browser zoom across devices are unverified; reduced viewport height and
200% text scaling are approximations. No claim of exhaustive visual coverage of
every rare dialog/empty/error state or every browser engine is made. No database
migration is required for this change. Test tooling was installed only in ignored
`.openai/auth-test`; application dependencies are unchanged.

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

## Faculty-based teaching workspace — 2 December 2026

### Interface and selection state

The former access dropdown is replaced by two navy-and-gold workspace choices:
**My sections** and **Shared sections**. The reusable toolbar lives in
`public/teaching-workspace.js` and `public/teaching-workspace.css` and is rendered
below the header on Overview, Tasks, Reviews and Classes. My sections has academic
term and section controls. Shared sections adds a searchable assigned-faculty
combobox and filters the dependent section choices. Faculty options show initials,
the existing verified professional display name, accessible section counts and
active student enrollment counts. No professional title or faculty record is
invented. Counting enrollments is explicit because one student can join multiple
sections; dashboard student totals remain unique within the selected scope.

`facultyScope`, `academicTerm`, `assignedFacultyId` and `sectionId` form one shared
selection. The pure `teachingSelection` function validates that hierarchy at boot,
on parent changes and after background refresh. Parent changes reset the section
to an aggregate selection, reset pagers and task data, cancel page requests, and
reload the scoped summary before rendering results. Request tokens and full scope
keys discard superseded responses. The default is My sections; All my sections,
All shared faculty, All shared sections and All sections for this faculty provide
aggregate views. Reset returns to My sections across all recorded terms. The footer
announces the current workspace, selected faculty and section. Existing in-memory
state persists between faculty pages; a fresh session defaults to My sections.

Section options and faculty counts use the already-authorized section metadata.
Dashboard summaries, completion, section progress, queue, activity, paged review
results and student results use the same filters. Classes also limits its class
directory to the selected section. Tasks still requires a specific section for its
24-slot Quest Card and owner-only editing.

The Reviews action **Search all authorized sections** explicitly queries all owned
and delegated sections across recorded terms, without overwriting the retained
teaching selection. Its separate `reviewGlobal` state, explanation and return
action make that broader reach visible. Student, ID, quest, section and faculty
search, status tabs, date filters, pagination and review details remain available.
Changing the teaching selection returns Reviews to workspace search.

Both searchable controls support arrows, Enter, Escape, typed filtering, dismissal,
selected-state announcements and no-match feedback. Controls have 44px or larger
targets and a 2px focus indicator. Desktop selectors share a row; smaller screens
wrap and then stack them. Text contrast is measured on the actual rendered toolbar.
An open class-settings disclosure now survives background renders of the same
section; switching sections does not retain the old disclosure.

### Backend and database compatibility

`workspaceParameters` validates the optional `facultyId` UUID and permits it only
for Shared sections. The compatibility reader rechecks the active faculty role,
owned sections and explicit reviewer grants. It rejects inaccessible faculty and
mismatched faculty/section choices, then filters authorized sections **before**
reading enrollments, quests and attempts. Summary, directory and review modes
therefore share the same owner constraint. The assistant context also receives
the selected assigned-faculty filter.

No new database table, column, policy, RPC argument or migration is needed. Requests
for an individual shared faculty use the existing authorized compatibility reader;
aggregate requests continue using the installed optimized RPC, with the existing
missing-RPC fallback. The new parameter is deliberately stripped from RPC calls
to avoid repeating the earlier deployment compatibility failure. Permissions,
evidence access and review writes remain governed by the existing backend and
transactional review function. Shared access grants no class deletion, roster,
invitation-code, quest editing or ownership privileges. Actual reviewer attribution
and notifications are unchanged.

### Files, verification and limitations

Created: `public/teaching-workspace.js`, `public/teaching-workspace.css`, and
`tests/teaching-workspace.test.mjs`.

Updated: `public/app.js`, `public/faculty-pages.js`, `public/index.html`,
`public/live-sync.js`, `src/server/app.mjs`, `src/server/workspace.mjs`,
`src/server/workspace-compat.mjs`, `package.json`, `scripts/preview-workspace.mjs`,
`scripts/check-faculty-browser.mjs`, `scripts/check-auth-browser.mjs`,
`tests/faculty-workspace.test.mjs`, `tests/initialization.test.mjs`,
`tests/workspace-compat.test.mjs`, `README.md`, and this report.

Validation: `npm run check` passed; `npm test` passed **113 tests, 0 failures**,
including disposable PostgreSQL authorization and old-schema compatibility tests.
Authentication browser QA passed **22 grouped checks**. Faculty browser QA passed
**20 grouped checks**, covering
the hierarchy, real request scoping, term/faculty resets, keyboard selection,
cross-page selection, Reset, direct global search with a retained specific faculty,
bounded pagination, retry, owner actions, reviewer attribution, class disclosure
refresh and text contrast. `git diff --check` passed. Its four-screen layout checks cover 320, 375, 390, 768,
1024, 1280, 1366, 1440 and 1920px. Screenshots and machine-readable results are
local ignored artifacts under `.openai/faculty-qa/` and `.openai/auth-qa/`.

Individual-faculty queries aggregate authorized metadata in Node, so the installed
SQL aggregate remains faster for broad scopes. Live Supabase sessions, private
Storage, production query plans and manual screen-reader behavior were not
verified; database tests use disposable PostgreSQL and browser QA uses an isolated
synthetic fixture that never reads `.env`. No production migration, GitHub push,
commit or deployment was performed for this redesign.

## Phase 3 — student review implementation and verification, 2 December 2026

### Authorization findings and the client's library workflow

**An active teacher account does not automatically grant academic access to other
teachers' sections.** Current access is the union of active owned sections and
active sections named in `section_reviewers` for that teacher. Each row names a
section, reviewer, granting owner and timestamp. Owners grant or revoke each
reviewer in Classes → their section → Class settings → Review access. There is no
automatic course membership, faculty-wide sharing, group grant or inherited right
based on the teacher role. A missing delegation table permits owned sections only.

The shared-faculty picker groups the owners of these already-authorized shared
sections, filtered by academic term. Faculty with no accessible shared sections
are absent, including registered teachers whose accounts otherwise exist. Selecting
an owner narrows those authorized sections; selecting a section narrows academic
queries to its enrollment and quests. Names use `facultyDisplayName` and the
equivalent SQL formatter, including only administrator-verified titles. A missing
verified title legitimately produces a plain normalized name. Immutable historical
reviewer snapshots retain the attribution recorded at the time.

| Boundary | Enforcement |
| --- | --- |
| Active authenticated faculty | `createAuthorizer` validates Supabase Auth and the database profile on every protected HTTP request. |
| Academic read/review scope | `facultyAccess`, scoped RPCs and student-detail checks resolve ownership plus explicit reviewer grants. |
| Direct database reads | RLS uses `can_review_section`; inactive/unrelated faculty and students do not inherit section review access. |
| Grant administration | Only `requireOwnedSection` can list/manage a section's reviewer grants; service-only grant table permissions prevent direct browser writes. |
| Class, roster, enrollment, invitations and quests | Owner checks remain in the HTTP handlers. Sharing adds no management privileges. Database grants/RLS independently restrict direct writes. |
| Decisions | The service-only `review_submission` RPC validates the authenticated actor, active student, enrollment, section grant and latest pending attempt. Pair/row locks prevent conflicting decisions. |
| Attribution | Decision, actual `reviewed_by`, timestamp, immutable audit event and assigned-owner notification commit together. The assigned owner and actual reviewer remain separate. |
| Student endpoints | Teacher-role checks precede aggregation, student details, quest reads and evidence review; clients cannot supply another trusted actor. |

**Workflow assessment:** a student can approach another available teacher only
when that teacher already has a grant for the student's section. The current model
supports delegated library review but does not guarantee the client's broader
"any available authorized RizLife faculty" experience. Without prior grants, the
available teacher cannot find or review that student. Universal collaboration for
20 sections and 10 teachers would require up to **180 section/reviewer grants**.
That is administrative overhead and a real operational constraint, not a UI issue.

**Proposed alternative, not implemented:** introduce administrator-approved,
course-and-term faculty membership, with an explicit collaborative-review right.
Active approved members could read/review active enrolled students within that
course/term. Ownership would continue to govern quests, rosters, invitations,
enrollment approval, deletion and ownership changes. Keep explicit reviewer grants
for exceptions, record membership changes, revoke promptly, retain actual reviewer
audit attribution, and apply the same checks to search counts, evidence, SQL reads
and transactional decisions. This materially broadens academic visibility and
requires client approval plus a reliable course/term membership source. It cannot
be inferred safely from `profiles.role='teacher'`. No membership table, broad
policy, grant expansion or production authorization change was made here.

### What Phase 3 implements

Reviews now has a **By student** default and a **By submission** queue, with a
persisted user preference. Student rows include initials, full name, Student ID,
authorized section/assigned-faculty contexts, status counts and last activity.
Multiple enrollments produce one student group with multiple contexts, rather
than duplicate students. Students without submission records are outside this
review-results index; the existing Classes directory remains the enrollment view.

Opening **View quests** fetches one student's authorized quest metadata, published
completion, pending and returned work, section, assigned faculty and academic term.
The 24-slot card labels unassigned, unpublished, archived, awaiting submission,
pending, approved and returned work from actual quest/attempt states. Evidence and
attempt history load only when a specific submission is opened. Instructions,
requirements, evidence, actual reviewer and feedback remain in the existing review
dialog. Previous quest, Next pending quest and Return to student support sequential
inspection. Approval/return remains individually confirmed; no bulk decision or
automatic approval exists. After a decision or concurrency conflict, the student
metadata refreshes. Search, mode, scope and pagination remain intact.

Status cards now act as the filters, removing duplicate status tabs. Submission
counts and distinct matching-student counts are separate and formatted with
thousands separators. The sidebar uses a compact count with an exact accessible
label/tooltip; its scope is explicitly the selected Teaching workspace, rather than
the optional global Reviews search. Additional date range, sort and Reset filters
are in a disclosure; date interpretation remains Asia/Manila. The workspace has
shared expanded/collapsed state, retains selected values and announces its scope.

### Queries, pagination and rollout

`/teacher/review-students` aggregates complete authorized latest-attempt results
before applying status selection and paging unique students. `/teacher/reviews`
retains individual attempts. The `reviewResults` compatibility path performs this
on the server, not by grouping one browser page. List responses exclude evidence,
attachments and private storage paths. Search is debounced; stale requests are
aborted/discarded. Page sizes are limited to 20, 50 and 100, with stable ordering,
result ranges and First/Last navigation. Selected-student detail queries are batched
by authorized section/quest IDs and fetch no evidence URLs. A separate correction
also limits the older student-card evidence-signing path to its allowed quest IDs.

The optional, transactional, rerunnable
`supabase/student-review-workspace-migration.sql` creates only a separate
**service-only read function**. It reuses the private latest-attempt/review index,
existing indexes, profiles, enrollment and grant relationships. PostgreSQL performs
grouping, counts, status selection, stable sorting and pagination in one RPC. The
function revalidates the active actor and explicit section grants, including
assigned-faculty constraints. No browser role may execute it directly. It changes
no table, academic record, RLS policy or write privilege. Apply it after
`faculty-workspace-migration.sql` in a backed-up staging project before considering
production rollout. Older application versions keep using their existing RPC.

Missing `faculty_review_workspace` (`PGRST202`/`42883`) uses the existing scoped
server reader; permission, session, network and other backend failures do not
trigger fallback. This avoids another missing-migration startup outage. The Node
fallback still reads all authorized metadata before aggregation, so the optional
SQL function is recommended for thousands of attempts and long history. Normal
student search avoids Auth account enumeration; email searches in the fallback
page through the Auth directory until authorized IDs are resolved. The SQL path
uses the Auth ID join instead. Shared institutional email is a search key for
already-authorized students, as requested; email values remain absent from shared
list responses. There is no course-wide access expansion.

### Actual live Supabase verification status

**BLOCKED — no actual Supabase integration check passed in this environment.**
The checkout had no `.env` or configured Supabase URL, publishable key, server secret,
staging project designation or dedicated account credentials. No connected Supabase
tool was available. The live harness exited at its configuration guard, before any
Supabase request. A request for staging access was left pending while independent
implementation and isolated testing continued. No production project was used, and
no genuine academic record was modified for QA.

| Requested live check | Actual result |
| --- | --- |
| Multiple registered faculty and eligible shared faculty | Blocked: dedicated authenticated staging accounts unavailable. |
| Faculty → authorized sections → correct students and quests | Blocked live; source inspection, disposable SQL and isolated UI checks pass. |
| Scope-consistent dashboard metrics and authorized global search | Blocked live; disposable SQL and isolated UI checks pass. |
| Cross-teacher evidence delivery and approval/return | Blocked live; transactional PostgreSQL and isolated UI checks pass. |
| Actual reviewer attribution and student progress | Blocked live; PostgreSQL attribution and isolated UI progression pass. |
| Assigned faculty sees outcome | Blocked live; PostgreSQL owner-notification transaction passes. |
| Unauthorized management and student faculty-operation denial | Blocked live; backend inspection and disposable permission checks pass. |
| Supabase Auth cookies, PostgREST schema cache and private Storage URLs | Unverified against the actual service. |

`scripts/check-staging-collaboration.mjs` is a prepared **real HTTP/Supabase** harness,
distinct from fixture QA. It binds the real application handler to loopback and
requires the existing `SUPABASE_*` settings plus the following local, ignored
environment settings. Never paste passwords or service secrets into reports or Git:

- `RIZLIFE_QA_ENVIRONMENT`: explicitly `development` or `staging`.
- `RIZLIFE_QA_PROJECT_URL`: must match the designated `SUPABASE_URL`.
- `RIZLIFE_QA_OWNER_EMAIL` / `RIZLIFE_QA_OWNER_PASSWORD`.
- `RIZLIFE_QA_REVIEWER_EMAIL` / `RIZLIFE_QA_REVIEWER_PASSWORD`.
- `RIZLIFE_QA_STUDENT_EMAIL` / `RIZLIFE_QA_STUDENT_PASSWORD`.
- `RIZLIFE_QA_SHARED_SECTION_ID`: an existing section owned by the owner account
  and already granted to the reviewer, with the test student enrolled.
- `RIZLIFE_QA_PRIVATE_SECTION_ID`: a section inaccessible to the reviewer.

By default the harness performs real sign-ins and read-only academic assertions:
roles, grants, scoped metrics, student/quest results, global search, denied private
section access, denied shared invitation-code access and denied student faculty
reads. It does not create accounts, sections, evidence, grants or synthetic records.
Destructive write-denial probes against real classes are deliberately omitted.
Management write restrictions are instead tested in disposable PostgreSQL.

To verify a **pre-existing disposable staging** decision, additionally provide
`RIZLIFE_QA_SUBMISSION_ID` and explicitly enable
`RIZLIFE_QA_WRITE=review-dedicated-fixture`. Before the one approval, all three Auth
accounts must already have administrator-set `app_metadata.rizlife_qa=true`, the
section name and student's ID must start with `QA-`, and the selected submission
must belong to that student/section and still be pending. The harness inspects
the evidence endpoint, approves that dedicated attempt, then checks actual reviewer,
assigned owner, student result and owner notification. It never claims these write
checks passed when the gate is disabled. Manual content assessment of evidence and
human acceptance remain separate from this automated integration test.

### Completed isolated verification and visual findings

`npm test`: **118 passed, 0 failed**. Disposable PostgreSQL executes the real schema,
RLS and review functions with **10 faculty, 20 sections, 600 students, 480 quests and
14,400 attempts**. Phase 3 tests cover unique grouping across multiple enrollments,
all-before-page counts, non-overlapping pages, sizes 20/50/100, search, email lookup,
unrelated/inactive/student denials, service-only RPC permissions, old-schema fallback,
reviewer/owner separation, atomic notifications, rollback and concurrent decisions.
Direct shared-faculty deletion, ownership change, roster deletion and invitation-code
access are also denied by PostgreSQL grants/policies. Reapplying both optional read
migrations succeeds. Grouping query timings are recorded as disposable PostgreSQL
diagnostics, **not production or Supabase performance claims**.
`npm run check` and `git diff --check` passed. This buildless repository has no
separate lint, TypeScript or production bundling/build command.

Browser QA uses only `scripts/preview-workspace.mjs`, whose loopback fixture never
loads `.env` or connects to Supabase. Faculty checks passed **22 grouped checks**;
authentication checks passed **22 grouped checks**, including password eye alignment,
pending button dimensions and contrast. Four faculty pages are checked at 320, 375,
390, 768, 1024, 1280, 1366, 1440 and 1920px; authentication adds 2560px. Grouped
student pages, sequential decisions, progress refresh, actual-vs-assigned labels,
scope collapse preservation, faculty search, long names, 20-section lists, empty
shared states, global search, retry and responsive containment are exercised. These
successful UI responses are fixtures, not evidence of live Supabase integration.

Visual inspection found and fixed a toolbar heading overflow at 320px, a desktop
search field limited to 300px, a wrapping pagination label and a class disclosure
closed by background refresh. The compact toolbar is approximately 64px tall on
desktop; expanding remains an explicit action. Navy/gold controls use explicit
foreground colors, dropdowns escape their container, long names wrap in options,
and empty states explain that an owner must grant access. Tables intentionally
scroll inside focusable containers on narrow screens, without page overflow.
Screen-reader acceptance and real device/font rendering remain unverified.

### Files, screenshots and remaining blockers

Phase 3 creates `public/student-reviews.js`, `public/student-reviews.css`,
`src/server/student-reviews.mjs`, `src/server/review-groups.mjs`,
`supabase/student-review-workspace-migration.sql`, `tests/student-reviews.test.mjs`,
and `scripts/check-staging-collaboration.mjs`. It updates the shared Teaching
workspace JS/CSS, page rendering, application/review integration, HTTP handlers,
optional compatibility reader, entrypoint assets, script checks, isolated fixtures,
browser checks, disposable database tests and this README/report. This commit also
includes the previously local Teaching workspace redesign and its regression tests.

Populated desktop/mobile screenshots are included under `docs/screenshots/`; the
additional faculty picker, long-name, empty-state and nine-width artifacts/results
remain under the ignored `.openai/faculty-qa/`. All displayed people and academic
records in those screenshots are explicitly synthetic development fixtures.

- [Populated review desk — desktop](screenshots/phase3-review-desk-desktop.png)
- [Populated review desk — mobile](screenshots/phase3-review-desk-mobile.png)
- [Student quest workspace — desktop](screenshots/phase3-student-desktop.png)
- [Student quest workspace — mobile](screenshots/phase3-student-mobile.png)

Remaining blockers: configure the designated staging project and existing dedicated
test accounts; run the real read-only integration harness; authorize/provide a
disposable pre-existing QA submission for the gated write checks; inspect actual
PostgREST query plans and private Storage delivery; obtain an institutional decision
on course-level collaboration before any authorization expansion. No production
migration, permission expansion, academic test write, deployment or push was made.
The user explicitly requested a local commit, superseding the attachment's default
instruction not to commit automatically.
# Classes / Reviews responsibility refinement — 2 December 2026

Classes now shows enrollment identity and last activity, with name, Student ID and
activity sorting. Review statistics, progress columns, status chips and review-based
sorting are removed from Classes; overview monitoring and Reviews remain available.
Invitation codes remain prominent for owners. Settings contains manual enrollment
and roster import. Each owned roster row has a disclosure with Remove student,
which still uses the existing confirmation dialog and protected backend operation.
Shared rows expose review navigation without management controls.

Student names and View reviews navigate to `#reviews` with stable scope, faculty,
section and student identifiers. The existing authorized Quest Card renders within
Reviews, activates that sidebar destination, and provides Back to Class. Per-class
search/sort preferences survive this round trip within the current session. Refresh
retains selected student/class via the URL. Older student links under Classes
redirect to Reviews. Landing breadcrumbs show only Classes; explicit My/Shared,
faculty, class and student levels appear only when entered. Empty classes hide
search/sort controls. No backend permission or migration changes were made.

Modified implementation: `public/class-flow.js`, `public/class-flow.css`,
`public/faculty-pages.js`; checks: `package.json`,
`tests/collaborative-workspace.test.mjs`, `scripts/check-faculty-browser.mjs`, and new
`scripts/check-class-browser.mjs`. Full regression: 130 tests passed. Syntax and
diff checks passed. The focused loopback browser check passed owned/shared flows,
student review URLs, reload, unavailable and empty classes, role-specific controls,
breadcrumbs, and 375/768/1440px containment. Screenshots are local fixtures under
`.openai/classes-refinement/`. The broader faculty browser harness was adjusted for
the removed roster controls but was not rerun end to end for this refinement.
Live Supabase sessions remain unverified. No commit, push or deployment performed.

## Clean routing, class-based Tasks and configurable proof — 2 December 2026

### Routing and navigation

`public/router.js` adapts the existing vanilla-JavaScript view dispatcher to the
History API. Internal links expose clean paths, clicks push history, Popstate
restores the corresponding view, and query filters remain in the URL. The previous
view hash representation is internal only. Old view hashes upgrade via replaceState
without an extra Back entry; non-view hashes, including Supabase invitation tokens,
remain intact for the existing invitation/session workflow. The app entrypoint has
a root base URL so CSS, scripts and assets load on nested routes.

Examples: `/overview`, `/tasks`, `/classes`, `/classes/my-classes/1`,
`/classes/shared-classes/<faculty-id>/2`, `/tasks/my-classes/1`,
`/reviews/my-classes/1/student/<student-id>`. The Node request handler serves the
entrypoint for these route families, while API handling and missing-asset errors
stay separate. Vercel has explicit route-family rewrites after the API rewrite.
Direct access, refresh and Back/Forward are tested locally; deployed Vercel behavior
is not claimed verified without an authorized deployment.

The sidebar retains its established appearance and persistence. Its desktop
hamburger becomes a compact panel-left collapse control, with Collapse/Expand
labels/tooltips, focus/hover feedback and directional change in collapsed state.
The existing mobile navigation drawer remains in use.

### Tasks and evidence workflow

Tasks now browses My classes or shared faculty/classes using the existing class
flow. Class cards show published/draft counts from a batched metadata endpoint,
without enrollment/progress duplication. Selecting a class opens its Quest Card.
The large filter bar and primary section dropdown are bypassed for the current
paged faculty workspace. Shared classes remain read-only for task management.

Create task provides search, owned-class checkboxes, All my classes, Clear selection,
a selected count and an explicit publishing confirmation. Eligibility reflects the
chosen Quest Card slot: occupied or unavailable assignments are disabled. The
server revalidates ownership and slot uniqueness transactionally. The same evidence
policy is supplied to every selected class. Existing unsupported fields—points,
deadlines and scheduled publishing—are not invented or displayed as fake counts.

Evidence requirements have two checkboxes: Proof link and Image upload. With both
enabled, radios choose either accepted type or both required. Additional instructions
are optional. The student form reflects those rules, uses native URL/file validation,
and preserves the existing submission/revision lifecycle. Faculty quest/review panels
show the policy and instructions. Evidence rendering handles a clickable proof link
and an image preview together; previews still load through the authorized review
endpoint. Legacy quests with a null policy retain link/text/image submissions.

### Database changes and security

`supabase/task-publishing-migration.sql` is a required staging-first update for the
new publishing/evidence capabilities. It adds nullable quest `evidence_policy` and
`publication_id`, nullable attempt `proof_link`, and `task_publications`. The latter
stores the immutable original definition, actor, selected classes and idempotency
request ID. Existing section-specific quest rows remain the assignment model because
student attempts and the 24-slot constraint already reference them. Definition fields
are materialized into those rows for backward compatibility; this avoids rewriting
the academic submission model. Editing explicitly changes only that class's row,
leaving other assignments and the publication receipt intact.

The service-only `publish_task` RPC checks an active teacher and owned active
classes, locks the request, and inserts every assignment in one transaction. A slot
collision rolls everything back. Repeating the same actor/request/body returns the
existing assignments; reusing the key for another body is rejected. Ownership is
rechecked on retries. Assignment guards/FKs prevent attaching an unrelated class
to a publication, and a unique publication/class index prevents duplicate assignment.
No shared-review right is converted into an editing/publishing right.

Policy shape and direct submission type requirements are checked in PostgreSQL as
well as the HTTP layer. Configured image evidence must use that student's quest
storage prefix. Proof URLs must use HTTP(S), including when submitted directly.
The HTTP upload flow retains enrollment checks, pending/latest-attempt protection,
JPEG/PNG/WebP signature validation, private storage, non-overwriting random paths,
orphan cleanup on failed insertion and short-lived signed URLs. New image requests
are capped at 2 MB in the application; old stored images are unaffected. Private
Storage behavior is reused, not replaced by a second upload system. Actual Supabase
Storage policies/URL delivery still require staging verification.

The new RPC does not become a boot prerequisite. An absent publishing RPC gives
a task-operation-specific 503. Missing evidence columns also produce an installation
message rather than an opaque database response. Apply after the collaborative
review migration in a backed-up staging project; the new migration is transactional
and rerunnable. No live migration or production academic write was performed.

### Loading and measured performance

Review filter labels stay visible with no fabricated zero or dash counts. Loading
uses small row-shaped skeletons. Existing query deduplication, abort/stale-response
checks, per-user caches and permission-change invalidation remain in place. Changed
or revoked scopes discard cached results; no new cross-user cache was introduced.
Unchanged cached views are reused, while changed data may show a brief refresh state.

Tasks class changes now fetch quests directly instead of first waiting for an unused
dashboard summary. Class counts/occupied slots are aggregated in one batched query
and returned as small per-class summaries. Publishing ownership is checked inside
the transaction rather than through one HTTP-layer query per selected class.
Submission duplicate detection now reads only the latest ID/status for that student
and quest, replacing the old full-history enrichment and evidence-signing path.

Measured browser comparison used an unchanged **d6486fa** checkout and the working
version on separate loopback fixture servers, identical browser/viewport and no
artificial app delay. Switching Tasks from class 1 to class 2:

| Version | API requests | Elapsed in the measured sample |
| --- | --- | --- |
| Committed baseline | dashboard + quests (2) | 82 ms |
| Working refinement | quests only (1) | 67 ms |

That sample removes one request/serial dependency; the timing is not a statistically
established production speedup. A separate focused run measured a cold Tasks view at
240 ms / 4 API calls and a cached return at 10 ms / 0 additional calls. Raw fixture
results are in `.openai/task-refinement/`. Live Supabase latency, PostgREST query
plans, Storage delivery and production Vercel timings remain unmeasured.

### Verification, files and limits

Full application regression: **136 passed, 0 failed**. New PostgreSQL tests execute
the migration twice, publish to two classes, reject unauthorized owners, retry
idempotently, roll back duplicate-slot publishing, isolate edits and submissions,
enforce proof combinations and reject forged storage prefixes/URLs. Existing review
concurrency, attribution, enrollment and permission tests remain green. Router tests
cover route conversion, invitation token preservation and rewrite configuration.
The real Node handler is tested on nested paths and missing assets.

The focused browser workflow passes multi-class creation, slot-aware selection,
required-both student submission, faculty proof-link/image display and verification,
legacy deep links, clean URL refresh, Back/Forward, persistent sidebar collapse and
375/768/1440px editor containment, with no page errors. Authentication browser QA
passes **38 grouped checks**, including registration, password visibility alignment,
logout, focus and responsive cases. Browser records are synthetic; PostgreSQL is
disposable. No claim of live Supabase integration is made. The older broad faculty
browser script still targets the previous hash/dropdown UI and needs adaptation
before it can replace the focused new-feature browser checks.
The existing platform-wide responsive script also passed **26 checks** covering
both roles across its desktop, tablet, mobile and landscape viewport matrix.

Created: `public/router.js`, `public/task-workspace.js`, `public/task-evidence.js`,
`public/task-evidence.css`, `src/server/evidence-policy.mjs`,
`supabase/task-publishing-migration.sql`, `tests/evidence-policy.test.mjs`,
`tests/router.test.mjs`, `tests/clean-route-serving.test.mjs`,
`scripts/check-task-refinement.mjs`, and `scripts/measure-task-navigation.mjs`.
Updated: application entrypoint/HTML, class flow, faculty/review/Quest Card helpers,
notification routing, HTTP handlers, Vercel config, isolated fixtures, authentication
browser fixture, affected unit harnesses, package checks, README and this report.

Screenshots under `docs/screenshots/tasks-evidence/` show fixture records only.

- [Tasks desktop](screenshots/tasks-evidence/tasks-desktop.png)
- [Task editor desktop](screenshots/tasks-evidence/editor-desktop.png)
- [Task editor mobile](screenshots/tasks-evidence/editor-mobile.png)
- [Student link-and-image form](screenshots/tasks-evidence/student-proof-mobile.png)
- [Faculty evidence review](screenshots/tasks-evidence/faculty-proof-desktop.png)

Remaining release work: provision authorized staging accounts, apply the migration
there, verify private uploads and retries through actual Supabase/PostgREST, then
validate deployed deep links when deployment is authorized. No commit, push or
deployment has been made for this request.

## The Scholar's Journey — visual-only Quest Board refinement

The student board now uses a compact expedition banner, navy/gold typography,
an inline SVG map/architectural compass decoration, parchment surfaces, numbered
medallions and existing status text. Verified work receives a green/gold seal;
available/not-started work has a navy compass; submitted work has an amber hourglass;
revision work keeps its return icon with a warm orange treatment. Empty slots are
muted, remain disabled and show no lock icon. Existing unpublished/archived labels
remain visible. These treatments represent existing states, not new mechanics.

Full titles wrap without line-clamping. The board uses six desktop columns, four
on smaller desktops, three on tablets, two on mobile and one below 340px. Cards
share row heights, keep comfortable targets, and have 180ms elevation/medallion
transitions with reduced-motion overrides. The existing quest evidence panel has
journal typography and dividers. Reviewer boards and faculty task cards use a
restrained version of the same visual identity. No chatbot or unrelated page was
redesigned. No progress calculation or existing information/control was removed.

Production changes are limited to `public/quest-journey.css`,
`public/assets/quest-expedition.svg`, one stylesheet link in `public/index.html`,
and presentation markup/icons/classes in `public/quest-card.js`. The SVG is embedded
in CSS so no server MIME configuration is needed. Quest IDs, order, availability,
event handlers, routes, API calls, completion rules, submission, publishing and
review logic are unchanged. No backend/database/security changes or dependencies.

Verification: the full existing regression suite passed **136 tests**. Syntax checks
and `git diff --check` passed. The focused `scripts/check-quest-journey.mjs` browser
check compares all 24 slot IDs, disabled states, modes/sources and onclick attributes
against committed `fa0ff73` and confirms exact agreement. It exercises existing
student states and empty slots, opens/closes the original panels, switches the
existing evidence type, checks submitted-only filtering and Next pending, preserves
reviewer controls, and checks reduced motion and text contrast (at least 4.5:1).
Responsive containment is checked at 320, 375, 540, 768, 1024, 1440 and 1920px.
Screenshots were rendered and visually inspected; they contain isolated fixture
records, not real academic data. Manual screen-reader certification is not claimed.

- [Student desktop](screenshots/quest-journey/student-desktop.png)
- [Student mobile](screenshots/quest-journey/student-mobile.png)
- [Faculty review board](screenshots/quest-journey/faculty-desktop.png)
- [Existing quest briefing panel](screenshots/quest-journey/quest-briefing.png)

This request remains local; no commit, push, deployment or live academic write was
performed.
# Teacher Tasks Quest Card follow-up

Applied the same parchment, navy-and-gold medallion treatment to the separate teacher Tasks renderer. The newer class-flow shell lacked the old `.course-tasks` ancestor, so container queries never activated and Grid mode displayed one oversized column. A dedicated `.course-task-board` presentation class restores the container and scoped styling without changing routes or task actions.

Published, Draft and Archived retain their task lifecycle meanings. Owner slots retain create/edit actions; unassigned shared slots remain noninteractive. Grid/List, search, filters and counts use their existing handlers. No authorization or backend changes were made.

Verification: 136 automated tests passed; syntax checks passed. Local fixture browser checks passed at 320, 375, 768 and 1440 pixels, including multi-column Grid, List metadata, owner create/edit dialogs and read-only shared empty slots. Screenshots use synthetic local fixtures, not production academic records. Live Supabase was not tested for this visual change.

- [Teacher Tasks desktop](screenshots/quest-journey/teacher-tasks-desktop.png)
- [Teacher Tasks mobile](screenshots/quest-journey/teacher-tasks-mobile.png)
- [Shared class empty grid](screenshots/quest-journey/teacher-shared-empty.png)

## Dynamic class invitation code status

The owner-only invitation card reads the existing `/teacher/sections/:id/join-code` endpoint. It displays a disabled `Loading code` button until status arrives, then `Create code`, `View code`, or `Generate new code` for a revoked code. Failed reads offer `Retry code status` rather than implying that no code exists. The current backend treats codes as permanent until revoked or replaced; expiry labels were not introduced.

The existing modal, copy control, replacement confirmation and revoke control are retained. Successful mutations update the matching class card and its status cache immediately. Status caches retain only active/revoked flags, not code text. The modal opens directly for its explicit owned section without fetching unrelated dashboard data. A second modal cannot be opened while one is present.

POST creation now sends `replace:false`. It reuses an existing active code and retries uniqueness conflicts without revocation, so concurrent or repeated creation requests do not silently replace a code. Explicit regeneration sends `replace:true` and retains the existing replacement RPC/compatibility path. The existing unique hash and one-active-code-per-section indexes, server teacher/ownership checks, and table grants remain authoritative. Student registration and code redemption were not changed. No SQL migration is required.

Validation includes backend helper tests for concurrent creation, per-section persistence and legacy-code protection; endpoint tests for student/non-owner rejection; and local PostgreSQL checks for uniqueness, owner-only replacement, rollback on replacement failure, and denied student table/RPC access. The loopback browser script covers loading/errors, create, immediate label update, actual clipboard readback, view, refresh, replace, revoke, regenerate, shared-class UI and 375/768/1440px layouts. Browser responses are isolated fixtures; these are not live Supabase integration results. No genuine academic records were changed.

## Ask Rizal grounding and reliability audit — 3 December 2026

Implementation is complete for the changes described below. Release acceptance remains incomplete: authenticated conversations against real faculty records could not be run without a test teacher login, and this machine cannot currently connect to OpenRouter. These limits must not be treated as passing live tests.

### Architecture and findings

The existing implementation already used OpenRouter tool calls, server-side faculty authorization, a fresh accessible-class catalog, signed conversation state, and deterministic card rendering. The main problems were gaps in entity binding, conversational state, metric definitions, and query selection.

| Issue / root cause | Implemented improvement |
| --- | --- |
| Student follow-ups had no persistent identity; retaining only a name could later select a namesake | Store a signed student ID, re-read active enrollments, follow renames, and refuse substitution after removal |
| Multiple quoted students or activities always used the first quoted name | Bind each tool call to its own explicitly quoted entity; clarify unbound requests |
| Conversational references depended heavily on a small set of phrases | Accept validated model-selected references after explicit entity and scope checks; retain up to 24 class IDs |
| Incomplete progress was labeled as merely awaiting verification | Separate verified work, pending teacher review, missing submissions, and returned work |
| Student lists unnecessarily required one class | Retrieve lists across authorized classes and distinguish unique students from class enrollments |
| Reviewer totals could be mistaken for the signed-in teacher's approvals | Add reviewer-attributed counts using `reviewed_by`; explicitly describe the latest-attempt and scope limits |
| Simple enrollment counts fetched activity records | Add a narrow enrollment reader that queries only membership and active student IDs |
| Empty classes still fetched submissions | Skip attempt retrieval when no members exist |
| Quest completion rankings and weighted analytics were absent | Calculate published quest rates, weighted assignment completion, completed enrollment percentages, and ranked class summaries |
| Greetings consumed paid provider requests | Handle simple English/Filipino greetings locally |
| Two-call and two-card limits dropped larger compound requests | Permit up to four validated calls/cards and reuse identical reads within a request |
| No way to explicitly reset stale conversational references | Add an accessible new-conversation control that clears context and retry state |
| `.env.local` was not loaded by the runtime | Load `.env.local`, then `.env`, preserving deployment-injected values |
| Assistant modules were absent from the existing syntax command | Add `check:assistant` and include it in `npm run check` |

### Factual definitions and supported behavior

Progress uses active student enrollments and published quests. Assignment completion is verified published assignments divided by possible published assignments, weighted across classes. A completed class enrollment has every published quest verified. A class with no published quests or no enrolled students has no meaningful assignment percentage and displays no invented rate. Cross-class lists label enrollment counts so one student in multiple classes is not silently treated as multiple unique students.

Review workload includes the latest attempt for each student/quest, including unpublished quests, matching the existing review workflow. Personal approvals are attributed to the actual reviewer and limited to latest attempts from active enrollments in the selected scope; this is not a lifetime review-event count. Missing or returned work is distinguished from submissions waiting on teacher verification.

The existing model and provider are retained. The model interprets English, Filipino, and Taglish into allowlisted read operations. Backend calculations construct academic facts and cards. Some Filipino/Taglish responses are localized; clarification and help text can still appear in English. Real model language quality remains unverified while the provider is unreachable.

RizLife has no structured quest deadline field, so deadline requests explain that limitation. The assistant offers portal navigation instructions but has no tool to enroll students, approve work, change grades, or alter academic records.

### Security and performance safeguards

- Active teacher authentication precedes assistant body parsing, record reads, and paid model calls. Existing campus/shared review policies remain authoritative.
- Explicit classes and named entities take priority over prior context. Missing, ambiguous, inaccessible, and mismatched targets never fall back to the first class. The class catalog cannot safely prove whether a record outside its authorized scope exists; missing-class wording therefore describes accessible classes.
- Invitation codes are owner-only. Card identity and current copy requests verify the class again. Failed record reads propagate as errors instead of becoming empty academic results.
- Model output is a strictly validated allowlist, with no arbitrary SQL, identifiers supplied by the model, or write operations. User-provided names must match the current request; retrieved academic records are not sent back to the model.
- Common private identifiers in user text are redacted before provider requests. No conversation transcript is sent. Signed context is user-bound, expires after 20 minutes, and contains IDs rather than copied academic statistics.
- Assistant request bodies are limited to 4 KiB. Existing upload limits retain their previous behavior. HTML is escaped, navigation targets are generated locally, and responses are not cached.
- Provider requests have a shared 19-second budget and one bounded retry only for a truncated response. Record-reader queries share an 8-second abort signal per read operation. The legacy catalog/code helpers still have their existing client behavior; this is not a new global end-to-end database deadline.
- Catalog, activity, quest, and code reuse is confined to one request. Dynamic academic data is re-read on the next question. Queries retain bounded pagination and ID batching.
- Existing per-user rate limiting and in-flight protection are retained. They are process-local and do not provide a distributed lock across multiple server instances. Deployment-wide controls need separate infrastructure and verification.
- Logs report latency, sanitized error categories, response-card counts, and provider token usage when returned. Logs omit prompts, academic records, keys, and invitation codes. No production monitoring dashboard or load-test result is claimed.

### Validation and observed responses

| Check | Observed result |
| --- | --- |
| `npm test` | 164 tests passed, 0 failed; includes disposable PostgreSQL policy/scale tests and new assistant regressions |
| `npm run check` | Passed, including assistant modules and live-check script |
| `git diff --check` | Passed |
| Focused faculty browser check | Passed using isolated fixtures at desktop/tablet/mobile sizes, including 360px width and a 390×420 keyboard-sized viewport |
| Browser behaviors | Pending indicator, real pending animation, duplicate-send guard, retry without duplicate bubbles, code refresh/copy identity, escaped content, four response components, progress bars, scrolling, and context reset passed |
| Visual inspection | Desktop invitation/comparison and mobile progress screenshots inspected under ignored `.openai/faculty-qa/` |
| Live Supabase health | Auth settings returned HTTP 200 during the initial session; a read-only database HEAD request passed on resumption without returning academic records |
| Live OpenRouter connectivity | Public endpoint request failed with `ECONNRESET`, including outside the sandbox; no model response was obtained |
| `npm run test:assistant:live` | BLOCKED: `RIZLIFE_QA_OWNER_EMAIL` and `RIZLIFE_QA_OWNER_PASSWORD` are missing |
| TypeScript / production bundle / lint | This repository has no TypeScript, bundler, or configured lint command. Native JavaScript syntax checks and production-route regression tests ran; no separate type-check, bundle build, or lint pass is claimed |

Observed fixture results include: a request for absent IT241 after discussing IT243 returns “I couldn’t find IT241 among your accessible classes. Please double-check the section name.” with no card; a shared-class invitation request returns “Only the class owner can view its invitation code.”; zero enrollment returns “IT242: 0 active enrolled students.”; the weighted analytics fixture returns 25% verified assignments; and the cross-class student fixture returns “1 student matches across 2 class enrollments.” These execute the real resolver/calculation code with synthetic records and substituted tool plans. They do not demonstrate live model intent selection.

No authenticated live academic chatbot responses are available for this report. Existing/nonexistent students and classes, near names, multiple entities, context switching, revoked access, empty results, provider errors, injected tool arguments, and permission checks have automated fixture coverage. Actual provider interpretation, Filipino/Taglish quality, campus account policies, real record agreement, and production latency/cost under concurrent faculty use still require live acceptance testing.

### Remaining acceptance work

Supply an authorized test teacher with an owned class through `RIZLIFE_QA_OWNER_EMAIL` / `RIZLIFE_QA_OWNER_PASSWORD` in the ignored environment file and restore OpenRouter connectivity, then run `npm run test:assistant:live`. It uses real HTTP authentication, the configured provider, and current records, and writes successful response evidence to ignored `.openai/assistant-qa/live-results.json`. Add designated reviewer/student accounts for broader live role probes and test ambiguous/empty classes where such records actually exist. No accounts, academic data, policies, or schema migrations were created or changed as part of this assistant work. Changes are local and uncommitted; no deployment was performed.

## Ask Rizal conversational routing audit

The reported behavior was an active-class card after `ok nc`. Source tracing found that all non-greeting messages reached OpenRouter with required tool selection. A valid `classes` call then read the authorized catalog and generated the reported card. The browser rendered the card attached to that response through its ordinary rendering path. Source tracing identifies a path that explains the report. The original provider call payload was unavailable, so its exact selected arguments could not be independently confirmed.

The same model now receives optional tools and may answer directly. The prompt gives the latest intent priority, separates social and educational turns from academic lookups, and distinguishes clarification, correction, cancellation, explanation, and recheck. Direct text carries no cards and never invokes record readers. A small whole-turn guard protects common social expressions if the model mistakenly calls an academic tool. That guard does not generate the ordinary model reply. A clarification no longer silently becomes an academic lookup. The explicit retarget action can reuse the prior operation for a short section switch.

The signed context still stores bounded references rather than a transcript. An acknowledgment may preserve the last academic scope. A cancellation clears it. A correction can retain the pending operation while dropping prior class and student targets. An explanation describes the prior metric without querying records. A recheck reads current records for the prior authorized scope and refuses to substitute a partially inaccessible scope. Activity-filtered queries and invitation codes need an explicit repeat before recheck. Topic changes through direct answers clear academic context. General educational replies use model knowledge and have no connection to the faculty data readers.

Catalog, student, and invitation readers remain read-only and run behind the faculty authorization boundary. Bulk invitation code requests are bounded to eight owned active classes and each code is checked through the existing owner-only reader. Shared-class requests receive a restriction message. Grouped cards use the existing copy action, which revalidates the latest class and code. Existing response escaping and per-message card rendering are preserved. No provider, database schema, or portal policy changed.

| Conversation | Observed regression result |
| --- | --- |
| Class lookup, followed by `ok nc` | A fixture model reply of “Glad to hear it!” appears as text. The catalog read count stays at one, and the new browser message has no card. A stray classes or verify call is blocked before record retrieval. |
| `How many students in IT242?`, then `Are you sure about that number?` | The fixture enrollment answer changes from 1 to 2 after a fresh read. The open IT243 page does not change the result scope. |
| `Wait ibang section pala`, then `How about IT243?` | The correction asks which section the teacher meant. An explicit follow-up reuses the enrollment operation for IT243. |
| `How about IT241?` when the fixture does not have IT241 | The assistant reports that it cannot find IT241 among accessible classes and makes no enrollment read for a substitute. |
| A class summary followed by `Who is José Rizal?` or `Wala na, thanks` | The educational answer and cancellation stay text-only, and the previous academic context clears. |

The automated suite and JavaScript syntax checks passed. The focused Edge regression using the loopback fixture passed at mobile, tablet and desktop sizes, including the acknowledgment after cards. These tests exercise provider response parsing, actual server routing and deterministic readers with synthetic inputs, and the browser rendering path. They do not certify live model interpretation. There is no separately configured linter, TypeScript checker, or bundler in this repository.

The live command includes the acknowledgment regression. It remains blocked on missing authorized teacher credentials in the local environment. A read-only OpenRouter connection probe also returned ECONNRESET with network permission. No live provider response, unauthorized data access, or production deployment was observed.

## Ask Rizal activity queries and expandable rosters

The reported query combined IT242, Task 2, and a student submission filter. The previous backend explicitly rejected activity filters on student-list actions. Its alternative readers could count reviews for a quest or show progress across all published quests, but neither could identify eligible students with no attempt for one quest. The generic clarification was generated by the server before a student list could be built.

The assistant retains OpenRouter and the existing model. A validated student query now combines published task slots or titles, submission predicates, a minimum missing count, optional named students, and an output choice. Multiple student predicates are evaluated together. Activity comparisons use independent counts with the same active-enrollment denominator. Class rankings by missing submissions count eligible student–quest pairs with no attempt. Explicit date ranges use latest-attempt submission dates and inclusive Manila calendar days. Relative ranges require dates. The schema has no stored due dates, grading results, or tracked drafts, so overdue work, late submissions, grades, and in-progress work cannot be inferred.

The reader starts with active enrolled students and joins each selected published activity to its latest attempt. Submitted includes attempts awaiting review, verified attempts, and returned attempts. Missing means there is no attempt. Incomplete means the latest attempt is not verified or there is no attempt. A returned or pending attempt is never counted as missing. Queries with counts alone avoid reading names. Lists read only the names on the returned page, and the provider receives no retrieved roster or private submission data.

When a class or activity is missing or ambiguous, the server offers current authorized choices and retains the query with its filters and output type. Teachers can click or name a choice. A count can become a name list, and a class or task can be switched without repeating the other valid parts of the request. Clarification previews offer up to 16 options and allow typed class or task names beyond that preview. Ambiguous student or faculty names require a fuller name or class scope. A stale or unauthorized selection cannot continue against a substitute class.

The task roster shows the class, published task, active enrollment, matching count, relevant submission progress, and five names. Expansion reads up to 20 names at a time using a stable student-ID cursor. Each page rechecks active teacher and class access, verifies the selected activity, and detects changes to matching membership or status before joining results. The page token is signed, time-limited, and user-bound. Expansion stays inside the conversation scroll area with the composer available. Other existing list cards reuse the expandable preview within their existing server limits. No database migration or academic write is required.

With synthetic records, the original wording returned the Task 2 card for IT242 and showed five of 20 missing submissions. Clicking “View all 20 students (+15 more)” loaded the remaining 15, and “Show less” returned to five. “Ilan ang hindi pa nagpasa ng Task 2?” without a class produced choices. Selecting IT242 returned a text count, and “Who are they?” opened the matching roster. Unit coverage includes zero through 250 students, latest resubmissions, returned and pending work, Manila date boundaries, ambiguous tasks, missing classes, and permission changes during pagination. The focused Edge fixture passed. The full local suite and native JavaScript syntax checks passed. No separate lint, type check, or bundle build is configured.

Authenticated teacher testing remains blocked without the local QA teacher credentials. The command is `npm run test:assistant:live -- --academic`. The fixture results validate the backend and UI behavior, with model intent supplied by fixture tool calls. Live language interpretation and production database latency remain unverified.

## Ask Rizal student search and profiles

The old named-student lookup inherited the page’s class scope, which defaults to owned classes. It also expected the supplied name to match a contiguous part of the roster name. This reproduces the reported failure when a student is enrolled in a shared class or their official profile includes a middle name. The old path loaded activity for the scoped classes before looking for the person. The screenshot shows the desired profile, and the exact production cause for that particular record could not be confirmed without an authorized live session.

The new resolver reads active student profiles through the teacher’s currently authorized enrollments, across classes unless a class or faculty scope is explicitly requested. It uses normalized names, ordered name tokens, and exact student numbers. Cautious spelling suggestions require confirmation even for a single candidate. Names that match multiple students appear in five-result pages with a dynamic total. A selected student keeps a signed, user-bound identity for follow-ups, and each request rechecks access before retrieving details. Full profiles, status queries, paginated activities, faculty name normalization, and shared task matching reuse the existing access catalog and database readers. Shortcuts on a profile read records directly without a model request.

Profile cards use the official name and stored number, current sections and active status, plus counts calculated from published tasks and latest attempts. The profile link opens the existing scoped student review workspace. Confirmed APC student email is available only within the existing owner-only contact boundary. Email lookup reuses the faculty directory RPC, and does not fall back to listing Auth accounts. Email and student numbers supplied as search input are masked before the provider call. The provider receives no retrieved student records. No database migration, writes, or policy changes are required. Scoped queries reuse existing membership and latest-attempt indexes. Name matching still reads the accessible roster in batches, so latency at production scale is unmeasured.

Fixture regressions exercise the original wording, middle names, partial names, a shared class with an unrelated page open, exact identifiers, masked email, duplicate and spelling choices, enrollment revocation, and latest-attempt follow-ups. The browser fixture checks the profile card, withheld email, and existing profile URL on mobile. Live validation with `npm run test:assistant:live -- --student` requires configured QA teacher credentials and a designated test student. There is no separate lint, TypeScript, or production build command in this repository.

## Ask Rizal faculty domain guard

The previous prompt explicitly allowed general educational answers and sent model prose directly to the chat. The server now classifies each nontrivial message before planning any lookup. It validates the classification schema, rejects invented or overlapping request spans, and sends the planner only the approved parts of mixed requests. The planner’s tools are checked against the approved route before any reader runs. Conversation replies, redirects, and clarifications use bounded server responses in English or Filipino. Model prose is never rendered. Simple greetings and acknowledgments and validated signed UI actions bypass classification.

A literary title can still identify a real RizLife activity. Requests for general summaries, tutoring, generated quizzes, or unrelated content receive a redirect. Earlier context can resolve an approved follow-up, but does not turn unrelated content into a valid lookup. Existing faculty, class, enrollment, and invitation permissions still apply. Overdue and late-submission questions explain the absence of stored due dates. The model, provider, frontend layout, and database schema are unchanged.

Fixture coverage checks scope validation, mixed requests, named activities, roleplay and fake tool output, signed-context follow-ups, no database reads on redirects, and faculty-only access. The mobile browser fixture also verifies the redirect renders as a message without adding an academic card. Supported nontrivial requests can use two model calls within a shared 19-second deadline. The classifier is semantic and can still misunderstand a request. Both stages use constrained responses, and permission checks and record validation remain independent of the model.

Authenticated validation via `npm run test:assistant:live -- --domain` was blocked by missing QA teacher credentials. A synthetic OpenRouter classification attempt also received a connection reset, so live model behavior was not verified. The repository has no separate lint, type-check, or production bundle command. `npm run check` verifies the native JavaScript entry points and assistant modules.
