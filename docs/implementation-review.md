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
