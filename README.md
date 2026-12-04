# Rizal Life

Rizal Life is a role-based course workspace for managing learning tasks, student evidence, teacher reviews, and verified progress. It uses Supabase Auth, PostgreSQL, and private Supabase Storage, with a small Node.js server that keeps administrative credentials out of the browser.

For institutional student sign-in, see [APC Microsoft authentication setup](docs/microsoft-student-auth.md).
For the independent Student and Faculty deployments, see [portal deployment setup](docs/portal-deployments.md).

## Requirements

- Node.js 22 or newer
- A Supabase project

## 1. Create the Supabase database

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in the project dashboard.
3. Create a new query, paste the entire contents of `supabase/schema.sql`, and run it.

This creates profiles, classes, enrollments, tasks, submissions, indexes, and Row Level Security policies. After signing in, the teacher creates classes, adds students to each class, and creates tasks for the selected class.

If the project was set up before class support was added, run `supabase/sections-migration.sql` once in the SQL Editor instead of rerunning the complete schema. The database keeps the internal table name `sections`, while the application consistently uses “Class” for users.

For an existing project, also run `supabase/security-hardening.sql` after the class migration. It removes overly broad Row Level Security policies and prevents teachers from reading or changing records outside their own classes.

Run `supabase/storage-migration.sql` once to create the private image-evidence bucket. The server issues short-lived signed URLs; the bucket is never public.

For an existing project, run `supabase/quest-card-migration.sql` once before deploying the Quest Card feature. It assigns every existing quest a stable slot from 1–24 within its class and prevents duplicate slots.

## 2. Configure local environment variables

Create a local `.env` file. In the Supabase dashboard, open **Project Settings > Data API** and copy the project URL and publishable key. Then open **Project Settings > API Keys** and create or copy a server secret key.

Fill in `.env`:

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-secret-key
APP_URL=https://your-production-domain.example
PORT=8765
```

Never expose or commit `SUPABASE_SECRET_KEY`. It bypasses Row Level Security and is used only by the Node server.

### Configure student invitations

RizLife generates a one-time Supabase invitation and opens a prepared Outlook Web message for the teacher to send from their APC account. No custom SMTP provider is required.

1. Under **Authentication > URL Configuration**, set the Site URL to the production application URL and allow `https://your-production-domain.example/accept-invite` as a Redirect URL.
2. Set `APP_URL` to the same production origin in Vercel. Do not include a trailing slash.

The prepared message uses a confirmation page before the real verification URL is opened. This reduces the chance that automated email link scanners consume the one-time invitation link.

Each invitation records the teacher-selected section in both the student enrollment and email metadata. Visiting `/accept-invite` without the signed invitation parameters does not activate an account or enroll a student; it displays an invalid-invitation message. Only the latest valid one-time Supabase invitation can establish the invitation session.

### Bulk student import

Faculty enroll students individually from **Class settings ? Enroll student**. First and last name, Student ID, and the official @student.apc.edu.ph email are required. The existing profile display name stores the submitted name parts together. Existing student names are preserved.

Teachers can also use **Add student** for manual, one-at-a-time enrollment. The manual form accepts the same name, email, and optional Student ID fields. Existing accounts are linked to the selected section; new accounts receive a prepared Outlook invitation.

### Join codes and student self-registration

For an existing database, run `supabase/join-codes-migration.sql`, `supabase/join-code-recovery-migration.sql`, and `supabase/pending-registration-migration.sql` once in the SQL Editor. Each section has at most one active join code. The code remains valid until its teacher replaces or revokes it, and it stays visible and copyable after refresh. Codes created before the recovery migration were stored as hashes only; they still work but must be replaced once before they can be displayed again.

Students without accounts may register using their full name, official `@student.apc.edu.ph` address, Student ID, password, and a valid join code. Because email delivery is not configured, this does not prove ownership of the Outlook mailbox. The account remains inactive until the teacher compares the submitted details with the official roster and approves it. Rejected, unapproved accounts are removed so corrected details can be submitted again.

Login and registration share an institutional layout and scoped styles in
`public/auth.css`. Registration has three steps: student identity, class enrollment,
and account security. Hidden steps remain in the form, preserving values when
going back without writing registration information to browser storage. Each step
is validated before continuing, and the entire form is validated before the
existing `/api/register` request. Class availability is verified only by the server
at submission; no unauthenticated class lookup is exposed. A confirmed pending
response displays the approval state without establishing a session.

The registration and invitation password validators preserve the supplied password,
including leading and trailing spaces, while retaining the existing minimum of
10 characters after trimming for policy checks, uppercase, lowercase, and number
requirements. Passwords are limited to 200 characters. Login uses the exact supplied
password. No database migration or new environment variable is needed for this UI.

Run `npm run check` and `npm test` for regression checks. For optional headless
browser QA, set `RIZLIFE_PLAYWRIGHT_MODULE` to an installed Playwright ESM entry
point and `RIZLIFE_BROWSER_EXECUTABLE` to an installed Chromium browser, then run
`node scripts/check-auth-browser.mjs`. The script checks isolated authentication
components, keyboard navigation, validation, failure recovery, duplicate submission
guards, contrast, and responsive layouts from 320px to 2560px. It writes screenshots
and results to the ignored `.openai/auth-qa/` directory. It neither connects to
Supabase nor creates accounts or simulates successful authentication. Live student
and faculty login, duplicate registration, class verification, and teacher approval
still require a configured test Supabase project and appropriate test accounts.

## 3. Install dependencies

```powershell
npm install
```

## 4. Create the first accounts

Create a teacher:

```powershell
npm run create-user -- teacher@example.edu "ChangeThisPassword!" "Professor Name" teacher
```

Create a student:

```powershell
npm run create-user -- student@example.edu "ChangeThisPassword!" "Student Name" student
```

The script creates a confirmed Supabase Auth user and the matching secured profile. It is intended for local administrator setup only; do not place real passwords in shell history, documentation, issues, or commits.

## 5. Run the application

```powershell
npm start
```

Open `http://127.0.0.1:8765`.

## Security model

### Collaborative faculty review

For optimized Phase 2 queries and verified faculty titles, apply
`supabase/faculty-workspace-migration.sql` **after** the collaborative-review
migration. Test it in staging first. If that new RPC is not yet installed, the
server reads real data from the existing tables with the same explicit access
checks, filters and response pagination; the workspace remains available. The
optimized RPC takes over automatically after installation. This migration adds
server-paged workspace queries,
private metadata views, and administrator-verified faculty title fields; it does
not expand faculty permissions or alter existing student approval requirements.
See the Phase 2 report in `docs/implementation-review.md` for the permission matrix,
data definitions, verification results, and deployment instructions.

Before deploying this version, run `supabase/collaborative-review-migration.sql`
after the existing migrations. New installations run `schema.sql` followed by
this migration and the storage migrations. The migration is transactional and
can be rerun. It adds explicit class reviewer grants, draft quests, immutable
decision snapshots, owner notifications, and transactional verification.
Existing decisions with recorded faculty and review timestamps are backfilled;
missing historical attribution is not invented.

After the collaborative-review, faculty-workspace, and student-review-workspace migrations, apply
`supabase/campus-faculty-review-migration.sql` in Supabase. Test in staging first.
It replaces individual reviewer grants with academic read and review access to active classes for
active, administrator-provisioned faculty. Existing grant rows and review snapshots are preserved.
If the new migration has not been applied, the app retains its previous review limits and class deletion requires the migration.
If the campus migration is installed before the reporting views, the server uses
the scoped compatibility reader for Sections, the dashboard, and Reviews until
those views are available. If installing the optimization migrations later,
reapply the campus migration last so its review scope stays in effect.

**Shared classes** lists other faculty and their active classes. Faculty can inspect enrolled
students and review submissions. Only the class owner can edit or delete a class, manage enrollment
or invitation codes, and modify quests. Cross-faculty reviews retain the reviewer and class owner
in the audit trail and notify the owner. Reviews still supports search across authorized classes.

Faculty Overview uses the same class browser as Classes. My classes opens a class
directly. Shared classes opens the faculty directory, then that teacher’s classes.
Overview statistics follow the selected scope and count each enrolled student once.

Class deletion requires a typed confirmation and blocks while registrations are pending.
Student accounts and decision snapshots are preserved. Private evidence files are removed after
the database transaction; the app reports any storage cleanup failure.


### Student-centered review desk (Phase 3)

Reviews defaults to **By student**, with one row per student across authorized
enrollments. **By submission** retains the chronological queue. Both modes group,
search, count and paginate on the server. Rows offer a student Quest Card workspace,
individual evidence inspection, actual reviewer attribution and navigation between
pending quests. Every decision still requires separate inspection and confirmation.
Page sizes are 20, 50 or 100; filters and result pages survive opening details.
The Tasks teaching filters can collapse to their selected scope without changing queries.
The sidebar badge counts pending submissions in the selected teaching scope,
even when Reviews explicitly searches the broader authorized scope.

For database-side student grouping and configurable submission pages, optionally
apply `supabase/student-review-workspace-migration.sql` after the Phase 2 migration,
in staging first. It creates a separate service-only read RPC; old clients and
schemas remain supported by the scoped server fallback. No permission policies,
academic records or production data are changed by this migration.

### Ask Rizal

Ask Rizal uses the existing `OPENROUTER_API_KEY` in the local environment and
Vercel. The existing DeepSeek V4 Flash model classifies teacher requests for
RizLife records, portal help, and genuine follow-ups. Off-topic requests get
a short redirect. Mixed requests pass only the validated RizLife portions
to the read-only lookup planner. The server resolves classes,
calculates counts, checks permissions, and builds the response cards. Academic
records and invitation codes from Supabase stay on the RizLife server and the
authorized browser. The provider receives redacted input and limited context
about previous lookups without the chat transcript. Simple greetings and
acknowledgments are handled locally. The server renders the response using
verified records and approved portal guidance.

The faculty workspace supports class search, progress, pending reviews,
published quests, and owner-only invitation codes. RizLife has no quest due-date
field. The chat is buffered and shows a pending indicator. Follow-up context
expires after 20 minutes, and record reads are fresh. Ask Rizal uses the existing
schema and class policies. To run its focused browser check, start the fixture
server and run `npm run test:faculty-browser -- --assistant-only`.

Ask Rizal binds explicit section identifiers from the current message before it
can use page or conversation references. A failed lookup clears the prior class
selection. Named lookups confirm the supplied name against authorized records.
Invitation cards and their Copy buttons verify the returned class identity.
Activity-level student queries combine published quests with submission statuses
and can return counts, percentages, comparisons, or names. Queries for names
show five students first, then load up to 20 more at a time. Class and activity
choices continue the original query with current access checks. Missing
submissions are calculated from active enrollments without an attempt.
Student profile search defaults to all authorized active enrollments. It accepts
names, student IDs, and confirmed APC student email where the teacher owns an
enrolled class. Name collisions and spelling suggestions require confirmation.
Run `npm run test:assistant:live -- --student` with the QA teacher credentials and
`RIZLIFE_QA_STUDENT_NAME` to verify an authorized test profile and follow-up.
Acknowledgments can retain the previous lookup without reading records again.
Canceling clears that lookup, and a correction without a replacement target
clears its class and student references. Rechecks reread the prior authorized
scope, and explanations describe the relevant metric without fetching new data.

Student references use signed, user-bound IDs and are resolved against fresh
enrollment data. Lookups include missing/returned work, student lists across
accessible classes, reviewer-attributed approvals, weighted class analytics,
and published quest completion rankings. Up to four distinct lookups can be
handled per question. Simple enrollment counts avoid fetching quest attempts.
Progress percentages use verified published quest assignments; completed
students and completed class enrollments are labeled separately. Review totals
include latest attempts for unpublished quests as well.

The server loads `.env.local` before `.env`, while deployment environment values
retain priority. Run `npm run test:assistant:live` for real authenticated HTTP
checks against the configured database and AI service. This requires
`RIZLIFE_QA_OWNER_EMAIL` and `RIZLIFE_QA_OWNER_PASSWORD` for an authorized test
teacher with an owned class, plus the existing Supabase and OpenRouter settings.
Use `npm run test:assistant:live -- --domain` to check off-topic redirects
and mixed requests with the configured test faculty account.
Use `npm run test:assistant:live -- --academic` to check class selection,
student rosters, and continuation against that teacher’s records.
The script reads academic records and creates no accounts or academic data.
Successful response artifacts are saved under ignored `.openai/assistant-qa/`.
See the Ask Rizal audit in `docs/implementation-review.md` for validation limits.

`node scripts/check-staging-collaboration.mjs` exercises the actual local HTTP
server against a separately designated development/staging Supabase project.
It refuses to start without the local credentials, dedicated account configuration
and section IDs described in the Phase 3 verification report. It creates no test
data. Reads are the default; a review write additionally requires explicitly marked
QA accounts, a QA section/student and a separately enabled write gate.
Current live Supabase verification remains **blocked**, not passed: these staging
credentials and accounts were not available in the implementation environment.

An institutional administrator may use the existing account-provisioning command
with the optional teacher-only `--verified-title "Dr."` flag after verifying the
designation. It stores the title and its verification timestamp. The profile API
does not accept title changes, and no title is inferred from the teacher role.

Optional browser checks are `npm run test:auth-browser` and
`npm run test:faculty-browser`; both use the installed Playwright module and browser
configured with `RIZLIFE_PLAYWRIGHT_MODULE` and `RIZLIFE_BROWSER_EXECUTABLE`.
Start `node scripts/preview-workspace.mjs` before the faculty check. That loopback
fixture is synthetic, does not load `.env`, and must never be deployed as the app.

Reviews lock the student/quest pair and the selected attempt. The decision,
reviewer identity, timestamp, remarks, audit snapshot, and owner notification
commit together. Returned work creates a new attempt; pending and approved work
cannot be submitted again. The HTTP server supplies the authenticated actor to
the service-only review function; browsers cannot call it with another actor.

Dashboard progress uses published quests and active enrolled students. Review
lists retain archived-quest submissions. Evidence loads on demand when a review
opens. Database reads page past PostgREST defaults and large profile ID filters
are batched. The **All Sections** view counts each student once in the student
total and each assigned student/quest pair once in completion progress.

Class creation and editing accept an optional academic term. A teacher can reuse
the same class name in another term. When importing a roster whose Section name
exists in multiple terms, select the intended term-specific default section.
Verification changes are checked every five seconds using a small authorized
revision cursor; other workspace changes retain the 30-second background refresh.

Run `npm test` for application regression, render, workbook compatibility, and
disposable PostgreSQL tests. Tests seed 10 faculty, 20 sections, 600 students,
480 quests, and 14,400 attempts entirely in memory using PGlite; they do not read
`.env` or alter Supabase. This repository serves native JavaScript without a
bundling/build step or TypeScript configuration; `npm run check` validates the
production entry points and client scripts. CI runs checks, tests, and a
production dependency audit.

For an isolated synthetic-data UI preview, run
`node scripts/preview-workspace.mjs` and open `http://127.0.0.1:8876` for faculty
or `http://127.0.0.1:8876/?portal=student#quests` for students. This fixture server
is bound to loopback and never reads production credentials.

See `docs/implementation-review.md` for validation results and remaining limits.

- Supabase Auth verifies email and password accounts.
- Students can submit evidence and read only their own submission records.
- Students cannot approve work or change verification fields.
- Teachers can manage quests and review submissions.
- Every exposed table has Row Level Security enabled.
- The Supabase secret key stays on the server and is excluded by `.gitignore`.
- Student proof images are stored in a private Supabase Storage bucket with a 5 MB limit and short-lived signed URLs.

## Project structure

### Clean routes, task publishing and evidence configuration

Faculty pages now use History API routes such as `/tasks`,
`/classes/my-classes/1`, `/classes/shared-classes/<faculty-id>/2`, and
`/reviews/my-classes/1/student/<student-id>`. Existing view hashes upgrade to clean
URLs; invitation token hashes remain available for the existing session exchange.
The Node handler and Vercel rewrites serve the app on direct route refreshes.

Tasks uses the same My/Shared class browsing pattern. Create task supports a
searchable, slot-aware selection of owned classes and individual or multi-class
publishing. Shared review access does not grant publishing rights. Each assignment
keeps its own quest ID, student attempts and review history; editing changes only
the selected class assignment. Scheduled publishing, points and deadlines are not
added because this schema does not currently support those fields.

Apply `supabase/task-publishing-migration.sql` to a backed-up staging project after
the collaborative-review migration before enabling these publishing/evidence
features. The migration is transactional and rerunnable. It adds an immutable
publication definition/request record, class-assignment linkage, optional evidence
policies and optional proof links on attempts. Legacy quests retain their old
evidence behavior. Missing new schema reports an operation-specific update error;
it does not make workspace startup depend on the new publishing RPC.

Configured quests allow proof links, image uploads, either type, or both required.
Additional proof instructions are optional. New image submissions use the existing
private bucket and signed URL path, with JPEG/PNG/WebP signatures and a **2 MB**
application limit to keep base64 JSON requests bounded. Existing stored images are
still readable. Production Storage integration was not verified in this checkout.

`npm run test:task-refinement` runs the isolated task/evidence browser workflow.
Start the loopback fixture first and configure the installed Playwright module and
browser as for the other browser checks. `scripts/measure-task-navigation.mjs`
compares an unchanged committed fixture on port 8875 with the working fixture on
8876; it reports fixture timings and API requests, not production performance.

```text
public/               Browser interface served by Node
src/server/           HTTP server, routes, auth, and utilities
scripts/              Local administration utilities
supabase/             Database schema and migrations
serve.mjs             Small application entry point
.env                  Local-only environment configuration (ignored by Git)
```

## Useful commands

```powershell
npm run check
npm start
npm run create-user -- <email> <password> "<full name>" <student|teacher>
```
