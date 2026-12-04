# The Hall of Scholars

The `/leaderboard` route gives students a section ranking, a private standing and progress panel, scholar titles, medallions, and access to approved overall rankings. Faculty can browse owned and explicitly shared sections or open Overall for a combined ranking of authorized students. Section ranking entries link to the existing student Reviews workspace.

## Student scoring and eligibility

RizLife has no quest-point values. The Hall assigns a score of one per eligible quest whose latest submission is verified. Pending or returned work scores zero. A new attempt, status correction, archived assignment, or enrollment change is reflected on the next authorized read. There is no score ledger and no grade integration.

Personal completion is `floor(100 × verified published quests ÷ eligible published quests)` in the selected class. No published quests means no completion denominator. The thresholds are 0%, 20%, 40%, 60%, 80%, and 100% for Apprentice, Young Scholar, Explorer, Reformist, Nationalist, and RizLife Laureate. Laureate follows the supplied visual concept. The next threshold uses the ceiling of the required quest count. The First Achievement requires one verified quest, and the other medallions use 40%, 60%, 80%, and 100%. Titles and medallions reflect current qualifying progress. Publishing more work or correcting verification can move them back. The current session remembers the highest announced unlock to avoid repeated celebrations.

Competitive rank uses PostgreSQL `rank()` on verified quest count. Equal counts share a position and leave the usual gaps. Students with zero verifications are unranked. The podium includes ranks 1–3, displays up to nine tied entries, and links students to the ranking list for the rest. Multi-section comparisons count a student once using their highest qualifying enrollment, while their personal title remains based on the selected section. No activity date, submission speed, or enrollment date is used to award rank.

Student Overall requires the same recorded term and an identical set of published slots, titles, instructions, and evidence requirements. The migration fingerprints these fields, so editing the work in one section separates its cohort automatically. Overall requires two or more matching sections with owner opt-in, visible student rankings, and institutional approval. It shows abbreviated display names.

## Data and rollout

Apply [scholar-leaderboard-migration.sql](../supabase/scholar-leaderboard-migration.sql) to a backed-up staging database after the collaborative review, faculty workspace, and task publishing migrations. The migration is additive and rerunnable. It derives scores from existing enrollments, published quests, and indexed latest attempts. It creates one small settings table and service-role-only functions. Existing class records remain private until their owners enable student-facing rankings.

Institutional administrators can approve an eligible section by setting `section_leaderboard_settings.overall_approved` for its section ID using the existing administrative database access. An approved owner can then enable Overall in **Classes → Settings → Leaderboard settings**. Removing approval or visibility removes the section from overall comparisons on the next read. The application never writes the approval column. If the migration is missing, the Hall shows a setup message and other portal modules continue to work.

The API derives the actor from the authenticated session and the database rechecks role, active enrollment, ownership, and explicit review grants. Faculty with campus-wide review access still need an explicit grant for identifiable rankings outside their owned classes. Student and Overall payloads omit student IDs, UUIDs, emails, and private academic records. The school should treat abbreviated names as identifiable within small classes. Direct browser database roles have no leaderboard RPC or settings table privileges. Only authorized section views accept student-ID search and link to Reviews.

An in-flight board read is cancelled when the user leaves or changes scope. The open Hall reloads on successful verification signals from the existing review checks and same-browser messages. It also checks every 30 seconds while visible, and on reconnection or return to the tab, which covers peer-only Overall changes. The SQL response is paged at 20 entries and identical background responses leave the current view in place. The catalog is cached briefly for directory navigation. There is no new raw submission subscription. Rank history and student-managed aliases are not part of this release.

Students get deterministic Ask Rizal answers in the Hall for their own standing and next title, plus scoring and scope explanations. The general assistant endpoint stays faculty-only. Faculty leaderboard answers use the same scoped database reader and never execute a write.

## Verification and files

- Disposable PostgreSQL exercised real migrations and role checks, inactive and non-enrolled access, private defaults, aliases, exact cohort matching, term isolation, duplicate-verification rejection, revocation, ties, search, and pagination. The scale fixture measured **42–94 ms** for a 20-row page drawn from 480 enrolled students and 11,520 verified attempts across local runs.
- Separate browser sessions used synthetic rankings for the student and faculty interfaces. Checks covered direct routes, refresh, browser history, search, owned and shared navigation, combined views, settings, review links, automatic refresh, reduced motion, and widths down to 320 px. Production Supabase accounts and latency were not available for verification.
- All 212 automated tests passed. Browser regressions passed for invitation codes, Quest Details, multi-class publishing, evidence submission, and faculty verification. The authentication browser suite stopped at the existing logout dialog width assertion. It expected 400 px and measured 640 px on both the unchanged branch and this implementation.
- The migration and `src/server/leaderboard.mjs` implement the rules. `src/server/app.mjs` exposes the authenticated endpoints. `public/leaderboard.js` and `public/leaderboard.css` implement the Hall, with small navigation, Settings, Quest Card, assistant, and existing sync integrations. Tests are in `tests/leaderboard.test.mjs` and `scripts/check-leaderboard-browser.mjs`.

Browser fixture previews: [student desktop](screenshots/leaderboard/student-desktop.png), [student mobile](screenshots/leaderboard/student-mobile.png), and [faculty desktop](screenshots/leaderboard/faculty-desktop.png). Each uses fictional roster data.

## Faculty Overall rankings

Run `supabase/faculty-scholar-rankings-migration.sql` after the existing `scholar-leaderboard-migration.sql`. The additive migration exposes the new query to the server only. Faculty section rankings still use the existing scoped query until it is installed. The new Overall tab requires the migration.

Faculty Overall includes active students across active owned and explicitly shared sections. Each student appears once with their best eligible section by verified completion percentage. If their percentages match across sections, the displayed section has the higher verified count, then the lower section ID. Counts affect that display choice only. Equal percentages share a competition rank (`1, 1, 3`). Students with published work and no verified quests rank at 0%. Students without published work appear unranked and are omitted from the average. The verified quest total sums the displayed section’s count once per student. A podium appears when first, second, and third each have a distinct student with verified work.

The previous term, assignment-set, and opt-in comparison still applies to student-facing Overall and the existing Ask Rizal class lookup.
