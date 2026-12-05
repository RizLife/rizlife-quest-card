# Scholar Rewards production readiness

The implementation and migration are available for review. The production environment and its existing data have not been used for these tests.

## Requirements verified against the implementation

| Requirement | Status and implementation |
| --- | --- |
| Customizable frame definitions and artwork | Implemented in Rewards Management for explicitly granted catalog managers. A manager can choose from bundled artwork, edit names and descriptions, and control order, discovery visibility and new unlocks. The six milestones stay fixed. Adding a wholly new artwork file still requires an asset change. |
| Editable badge names, descriptions, and requirements | Implemented in Rewards Management. Managers can select bundled icons and set minimum verified count and completion percentage in the same class. Qualifying unlocks use stable badge IDs; edits or pauses do not remove an earned badge. |
| Customizable certificate templates with preview | Implemented under Certificates with an inline design preview and editable heading, title, course and achievement copy, and paper palette. Saving creates a versioned draft. The separate Publish action controls availability. The authorized class preview renders an unissued PDF using the selected template. |
| Template versioning | Implemented. Approval snapshots template version and supported printed fields. Later catalog edits do not change those fields on existing issuances. Preserve the renderer and versioned font when deploying future layout engines. |
| Professor signature | Implemented as an optional electronic attestation using the issuing professor's verified name. Only the class owner can switch it on or off for new issuances, and the decision is snapshotted. There is no handwritten-signature upload or cryptographic PDF signing. |
| Persistent preferences and avatar rendering | Implemented. Equipping requires an existing unlock through the API and SQL. Hidden or anonymous ranking identities do not receive another student's frame. |
| Notifications | Once-claimed notifications now show unlocked artwork, reward names, descriptions and a collection link. The existing review cursor detects progress changes for a visible student tab and the regular student refresh also detects issuance and eligibility notices. No existing Supabase Realtime subscription was present. The change uses no new connections or polling timer. |
| Ask Rizal | The student reward collection provides read-only, rules-based answers from the student's own authorized record. The faculty assistant also answers selected-student questions only in an authorized section. The student help path does not give access to the faculty assistant or to an AI provider. |
| Faculty management permissions | Class owners retain class-specific settings, issuance and publication authority. Shared faculty can view authorized history and use protected verification. Global changes need an explicit catalog-manager grant for an active faculty account and are logged. |

## Public QR security and rollout

1. Keep `RIZLIFE_PUBLIC_CERTIFICATE_VERIFICATION` unset or `false` on both portals for the initial deployment. The public API stays closed until it is set to the exact value `true` and a 32-byte hex secret is present.
2. After institutional approval, configure the same `RIZLIFE_CERTIFICATE_RATE_SECRET` (64 cryptographically random hexadecimal characters) on both portals, so each can generate the same PDF QR link. Public lookup is served by the faculty portal. Set `FACULTY_PORTAL_URL` to the stable HTTPS faculty origin in the faculty deployment. Keep the key in Vercel's server environment. A key replacement invalidates public QR signatures printed with the previous key. Re-download approved certificates to replace those QR codes. The older protected route continues to work. The existing `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `RIZLIFE_PORTAL`, and portal authentication settings are still required.
3. From **Leaderboard → Certificates → Issuance history** on the faculty portal, the class owner approves the institution-authorized display name for one issuance. Re-download its PDF for the public QR. Previously printed faculty-only QR codes keep working, and the history provides a Faculty verification link. Withdrawal immediately withholds the public fields. Re-approval after withdrawal rotates the public token, so old links stay withdrawn. Revocation remains visible on a published QR unless publicity is withdrawn.
4. The QR carries a random 256-bit token and a 128-bit HMAC tag in the URL fragment. The standalone page submits the token in a no-store POST and sends no cookies. Invalid or tampered tokens are rejected before the database. The service-only RPC allows 20 checks per keyed bucket per minute, across function instances. There are at most 4,096 buckets. A bucket may be shared by several addresses. Vercel's client-address header supplies the input, and raw addresses are not stored. Platforms with a different trusted proxy arrangement need to confirm that address handling before enabling.
5. A successful response contains only approved display name, achievement, institution, issue date, certificate ID and revoked status. Missing, withdrawn and disabled cases share a generic response. The verification page uses no third-party scripts, sends no referrer and discourages search indexing. A public QR is shareable by design. Institution policy must approve that disclosure.

[Vercel request header behavior](https://vercel.com/docs/headers/request-headers)

## Exact migration and data preservation

Apply the pending `supabase/scholar-rewards-migration.sql` once, after the existing `scholar-leaderboard-migration.sql` and `faculty-scholar-rankings-migration.sql` prerequisites are present. The task publishing and review prerequisites must already be present on the target project. Review the linked files before running any SQL.

- Creates `scholar_frame_rules`, `scholar_frame_unlocks`, `scholar_frame_preferences`, `scholar_badge_rules`, `scholar_badge_unlocks`, `scholar_section_awards`, `scholar_certificate_templates`, `scholar_certificates`, `scholar_certificate_revocations`, `scholar_active_certificates`, `scholar_award_notices`, `scholar_certificate_publication`, `scholar_public_verification_limits`, `scholar_catalog_managers`, and `scholar_catalog_audit`.
- Seeds six frame rules, five badge rules, and certificate template v1. Creates certificate student/term and section/history indexes, unique keys for earned rewards and active issuances, and a unique anonymous token index. Enables RLS and revokes direct access to all new tables for browser roles. Grants the minimum callable RPCs to the service role.
- Adds the `scholar_review_rewards` trigger on existing `public.submissions` for inserts and status updates. It can record rewards and notices from existing verified attempts. It does not modify the submission, quest, review audit, enrollment, account, or evidence storage policies. No existing rows are updated, moved or deleted by the migration.
- Uses one transaction and requests a PostgREST schema reload after commit. No deployment-time full-table backfill is required. A student's first rewards read reconciles existing eligibility. It uses approved enrollments, 24 actual course slots and current verified records. Previously superseded attempts do not count.

**Risks to check in staging.** Trigger DDL needs a lock on submissions. After rollout, the trigger adds query cost to status changes and is in the same transaction as the review. Schedule the migration away from active reviews. The new tables depend on compatible existing leaderboard calculation helpers. The original profile and evidence access policies stay in place. An existing course with fewer than all 24 published slots cannot be finalized, even if every currently published quest is verified.

## Grant the first catalog manager

The migration grants the role to no one. After approval, the institution's Supabase operator should identify the intended active faculty account by its verified identity and grant it using the profile UUID:

```sql
insert into public.scholar_catalog_managers (teacher_id)
select id from public.profiles
where id = '<approved-faculty-profile-uuid>'::uuid and role = 'teacher' and active
on conflict do nothing;
```

Verify that the intended account sees edit controls under **Leaderboard → Rewards → Scholar Profile Frames** and **Achievement Badges**, and draft and publish controls under **Leaderboard → Certificates → Certificate templates**. Ordinary class owners, shared faculty, inactive accounts, and students must fail direct catalog requests. Faculty can read frame milestones through an existing endpoint. To remove the permission, delete that account's grant row. Catalog edits do not require further Supabase record editing. Global artwork selection is limited to reviewed bundled assets, and template layout is limited to the supported print settings. Hidden rewards stay visible for students who already earned them; paused rewards grant no new unlocks. New issuances use the highest available template version. Retiring every version pauses issuance until a version is available again.

## Portal navigation

| Task | Local navigation and access |
| --- | --- |
| Rankings | **Leaderboard → Rankings → My classes, Shared classes, or Overall**. |
| Preview or issue an unissued certificate | **Leaderboard → Certificates → Recipients → My classes → class**. On an eligible row, choose **Preview** or select the recipient. Use **Select eligible on this page → Issue selected** for bulk issuance. The class owner must finalize the 24 required quests and approve issuance. |
| Change or preview a template | **Leaderboard → Certificates → Certificate templates**. Catalog managers can preview, duplicate, edit and publish versions. A class owner can use **Preview with a recipient**, then open **Preview** for an eligible student. |
| Review, revoke or reissue | **Leaderboard → Certificates → Issuance history**. For an owned class, select **Revoke** and give a reason. Use **Find recipient to reissue** on the revoked record and approve a replacement if the recipient is still eligible. |
| Frames and badges | **Leaderboard → Rewards → Scholar Profile Frames** or **Achievement Badges**. Catalog managers can preview and publish supported changes. Other faculty can view the frame artwork and milestones. |
| Student frame preview and preference | **Account menu → View Profile → Profile frames**, or **Leaderboard → Profile frames**. Select an artwork preview, then choose **Equip frame** or **Unequip frame**. |
| Student certificate status and PDF | **Leaderboard → My certificates**. Review eligibility by class and open **Preview or print** or **Download PDF** for an active issuance. |

The navigation changes use existing APIs and require no additional migration. Public checks of both Vercel portals found the older leaderboard bundle and HTTP 404 for the Scholar Rewards and catalog scripts. That check does not establish which migrations or grants exist in the live database.

## Deployment and recovery checklist

The GitHub release commit disables automatic Vercel deployments from `main` in `vercel.json`. After deployment is approved and the production migration is verified, remove that hold as part of the authorized rollout.

1. Confirm the staging schema prerequisites and take a current backup or approved export. Record active review behavior, dashboard utilization, and a few representative legacy enrollments and progress totals.
2. Apply the pending migration to staging. Check RPC visibility, the trigger, seeds, and existing storage policies. Count rows before and after. Test an existing student's first rewards load, a new verification, and a shared reviewer with read-only authority.
3. With approval, apply production SQL before releasing the portal builds. Keep public verification off for this release. Once the private routes pass live smoke checks, obtain explicit approval for public disclosure and enable the environment configuration separately.
4. Smoke-test live teacher/student sign-in, thumbnail evidence upload, progress and avatar persistence, class finalization, premature issuance rejection, one authorized issuance, PDF download, duplicate rejection, and protected QR validation. In a dedicated approved public test record, verify signed-out success, wrong and absent links, rate limiting, revocation status, withdrawal, and the protected QR after publication. Confirm no identifying fields beyond the approved display name and allowed certificate fields in browser networking.
5. For a public-verification incident, switch the feature flag off first. For a trigger or review regression, revert the application release and, with database approval, disable only `scholar_review_rewards` on `public.submissions`. Preserve the additive tables and certificate history. Reconciliation on student reads can restore earned rewards after the trigger returns. A failed pre-commit migration rolls back as a transaction; never drop issued certificate history as a rollback shortcut.

After the first manager grant, smoke-test a frame preview and publish, a badge rule change, a template draft and publish, a regular teacher's direct URL denial, and removal of a manager grant. In a verified student session, cross a milestone, check that the notice opens the collection and does not repeat after refresh, and ask about the equipped frame and certificate eligibility. Confirm an existing PDF still uses its prior template snapshot.

## Resource check

Public page assets are static. Malformed links have zero Supabase requests. An accepted signature uses one RPC plus one bounded rate-bucket update and indexed lookup in that transaction. PDF rendering remains on demand. The student card refresh replaces its previous revision read with one combined RPC that checks pending notices; a notice is claimed only when one exists. Preview updates use browser memory. Existing evidence and polling are still the larger likely workloads. Check live storage, egress and function dashboards before enabling public traffic. See the [100–1,000 student capacity estimates](scholar-rewards.md#capacity-scenarios).

## Local evidence

- The complete Node suite passed 217 tests. The disposable PostgreSQL audit preserved legacy evidence rows, reconciled an already-qualified student, rejected locked-frame equip and premature and duplicate issuance, and verified publication, withdrawal, revocation, limits, and RLS. The same audit passed with the leaderboard migration at the tracked upstream revision.
- A local 25-recipient, three-section issuance took 43 ms in the upstream-schema fixture. The public-QR sample PDF was 11,543 bytes, with a 46 ms first generation and a 20 ms median in a 12-render local run. Its QR decoded exactly and both accented names survived text extraction. These measurements exclude production network latency.
- Student and faculty browser fixtures covered frame equip, approval, and history. The signed-out verifier was tested at widths from 320 to 1440 px with valid, revoked, limited, and unavailable responses. The actual local HTTP handler returned the disabled response without a database connection. Both isolated Vercel production builds included the page and embedded certificate font.
- Rewards Management fixtures covered live frame and template previews, draft publication, direct-access denial, a frame-and-issuance notice, and a personalized student reply at widths from 320 to 1440 px. The disposable database verified that a class owner cannot edit the institution catalog, an explicit manager can, and catalog edits preserve earned rewards and past issuance snapshots. It also issued 25 certificates across three sections in 67–100 ms in the final local runs.
- `scripts/check-scholar-navigation-browser.mjs` checks the new primary views with isolated records. It covers bulk issuance, revocation and reissue controls, shared read-only access, manager previews, student frame equip and removal, certificate eligibility and the PDF download link. Screenshots are saved at 375 and 1440 px. Overflow is also checked at 320 and 768 px.
- The public verifier remains disabled by default. Neither Supabase production usage nor live account permissions have been measured during this review.
