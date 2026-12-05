# Scholar rewards and certificates

## Architecture audit

- **Academic records.** Enrollment uses `section_students` and active profiles. Published assignments are the existing active, non-draft quest rows. The leaderboard's `scholar_completion` reads the latest submission attempt through the existing student/quest index. Both reward flows use that function. Certificate finalization additionally fingerprints the contents and IDs of the 24 published slots and records the academic term.
- **Authentication and access.** The existing Supabase auth, Microsoft student checks, and server-side profile authorization remain the entry points. Explicit reviewer grants allow shared-class reads. Class ownership is required to finalize, issue, and revoke. Browser roles have no access to reward tables or RPCs. The portal's service role executes RPCs after authenticating the actor.
- **Storage.** Evidence and profile avatars use private buckets and authorized signed URLs. Evidence was capped at 2 MiB per attempt and the private bucket allowed up to 5 MiB. New evidence is resized to 1,800 pixels, encoded as WebP or JPEG, and capped at 600 KiB after compression. The API checks format and dimensions, and reuses the exact previous image for the same student's quest when its hash matches. Original files are not uploaded during compression. Existing attempts and images are retained under the existing academic policies.
- **Live refresh.** The repository uses visible-tab HTTP polling and browser BroadcastChannel, with a 5-second review cursor and a 30-second workspace refresh. These are not Supabase Realtime subscriptions. Certificate management replaces those checks on its own screen with a visible, deduplicated refresh no more often than once per minute. Student notices refresh after progress changes, on focus, and when opening Scholar rewards. Issuance and revocations can therefore wait until focus or the next rewards visit in an idle student tab.
- **Hosting.** Student and Faculty remain separate Vercel projects with one Node API per project and shared Supabase. Reward reads/mutations use one scoped RPC each. The leaderboard adds at most one batched cosmetic lookup for identities already visible in the ranking. PDF/QR packages load on demand. The feature adds no Supabase Edge Function, paid image transformation, websocket subscription, or permanent PDF object.
- **Production usage.** Repository behavior and local timings are measurable. Production bytes, requests, connections, CPU, and evidence mix are unknown until checked in the actual dashboards. Compare Supabase Database Size, Storage Size, cached and uncached Egress, and Realtime against the Vercel Function Invocations and Active CPU charts for the same interval. Existing usage in both projects and prior academic terms consumes part of these allowances.

## Capacity scenarios

Illustrative decimal units. Assume one full class per student, 24 quests, 1.4 attempts per quest, images on 25% of attempts, 120 KB mean compressed image, two downloads/views per new image, 1 KB estimated academic metadata per attempt, and 5 KB estimated award metadata including up to one certificate and indexes. Actual compressed sizes, evidence mix, retries, and storage overhead vary.

| Students | Award data | Attempt data | New evidence storage | Image egress | 1 PDF each | Extra Supabase Realtime / Edge Functions |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 100 | 0.5 MB | 3.4 MB | 101 MB | 202 MB | about 1.1 MB | 0 / 0 |
| 300 | 1.5 MB | 10.1 MB | 302 MB | 605 MB | about 3.2 MB | 0 / 0 |
| 500 | 2.5 MB | 16.8 MB | 504 MB | 1.01 GB | about 5.3 MB | 0 / 0 |
| 1,000 | 5 MB | 33.6 MB | 1.01 GB | 2.02 GB | about 10.6 MB | 0 / 0 |

At 100% image evidence, multiply the storage and image egress columns by four. The 600 KiB limit is a ceiling, not a typical file size. Images and retention are likely to exhaust file storage first. Images served repeatedly from signed URLs can also pressure egress. At the existing refresh cadence, one continuously visible tab for one hour can also generate 720 cursor requests and 120 refresh cycles, each of which can contain several requests. Measure real session duration and simultaneous visibility before projecting function counts.

Supabase Free presently includes 500 MB database, 1 GB Storage, 5 GB cached plus 5 GB uncached egress, 50,000 auth MAUs, 200 peak Realtime connections, 2 million Realtime messages, and 500,000 Edge Function invocations. Vercel Hobby has a 4.5 MB function payload limit and limits use to personal, non-commercial projects. The institution should verify whether its production use fits the hosting terms. Optimize evidence settings and measure retention and traffic before selecting a larger plan.

- [Supabase usage allowances](https://supabase.com/docs/guides/platform/billing-on-supabase)
- [Supabase pricing and egress](https://supabase.com/pricing)
- [Vercel Hobby plan and terms](https://vercel.com/docs/plans/hobby)
- [Vercel function limits](https://vercel.com/docs/functions/limitations)

Read-only inventory queries for the authorized project operator:

```sql
select pg_database_size(current_database()) as database_bytes;
select bucket_id, count(*) as objects, sum((metadata->>'size')::bigint) as bytes
from storage.objects
where bucket_id in ('submission-evidence', 'profile-avatars')
group by bucket_id;
```

## Academic and operational policy

- Frames unlock permanently at 0/5/10/15/20/24 in one eligible section, never by adding progress across classes. A teacher can stop future unlocks in their section. Previously valid cosmetics remain equipped or available. To remove an invalid unlock, review the source records and remove the unlock as an authorized database operator. The dependent equipped preference is removed via foreign key.
- The Conqueror certificate requires all 24 slots published and verified, a recorded term, explicit finalization, and a faculty owner's approval. A changed quest or term invalidates finalization until it is repeated. A certificate already issued keeps its snapshot and validity until the owner revokes it. The history surfaces changed eligibility for review. Reissuance links to the revoked record and only one certificate per student and normalized term can remain active for this single course award.
- Issuance batches of at most 50 are transactional. A duplicate, unauthorized, or newly ineligible recipient rolls back the whole batch. No PDFs are rendered while issuing or opening the roster.
- Issuance preserves the date, recipient and issuer names, section, term, verification origin, approved template fields, electronic attestation setting, and 24 assignment/attempt references. A signed-in faculty verifier can compare the printed name. The optional public endpoint requires both deployment approval and specific record approval. See the [release audit](scholar-release-audit.md) for configuration and verification.
- Ask Rizal's faculty entry point explains rules and can read current eligible counts for a selected authorized class. It cannot issue or change rewards. The student collection explains the same workflow while preserving faculty-only assistant access.

## Rollout after approval

1. Check the earlier leaderboard migrations are applied and try `supabase/scholar-rewards-migration.sql` in staging. It is an additive, one-time transaction. Preserve the previous dashboard configuration.
2. Set the Faculty project's `FACULTY_PORTAL_URL` to the stable HTTPS faculty origin. If it is unset, the issue handler uses the existing `APP_URL`/Vercel project origin. A previously issued certificate keeps its original QR origin.
3. Deploy both portals together after the database migration. Check distinct real student, owner, and shared-reviewer sessions, deployed PDF imports, a verified and a revoked QR, and a realistic phone photo upload before opening issuance to faculty.
4. Keep older renderer paths, versioned artwork, font bytes, and template rows available when adding a template. Register a corresponding renderer before enabling its version in the catalog. Update frame rule rows institution-wide. Bundle matching artwork and register its ID in the avatar renderer before introducing a new frame ID.

## Local verification

- Six shared SVG frame files total 3,901 bytes before HTTP compression.
- Disposable PostgreSQL issued 25 certificates across three sections in 44–62 ms in local runs. Issuance rendered zero PDFs. Production database latency and contention were not part of this measurement.
- A one-page sample with a long accented name and a vector QR was 10,613 bytes, with a 75 ms first render and an 18 ms local median. A pixel decoder recovered the verification URL and text extraction recovered the recipient and issuer.
- In Edge, a synthetic 2,400 × 1,600 text image went from 639,177 bytes to about 255 KB WebP at 1,800 × 1,200 in 283 ms. This fixture is not a measurement of production image mix or phone hardware.

## Files

- Database and tests: `supabase/scholar-rewards-migration.sql`, `tests/scholar-rewards.test.mjs`, and `tests/faculty-ai.test.mjs`.
- API, rendering, and assets: `src/server/scholar-rewards.mjs`, `src/server/certificate-pdf.mjs`, `src/server/certificate-assets/v1/`, `src/server/app.mjs`, and the Node dependency manifest and lockfile.
- Portal integration: `public/scholar-rewards.js`, `public/scholar-rewards.css`, `public/assets/scholar-frames/`, `public/app.js`, `public/index.html`, `public/portal-loader.js`, `public/leaderboard.js`, `public/quest-card.js`, `public/live-sync.js`, `public/review-sync.js`, `public/task-evidence.js`, and `scripts/preview-workspace.mjs`.
