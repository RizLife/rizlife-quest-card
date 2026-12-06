# RizLife evidence storage audit and local improvements

6 December 2026. Planning cohort: 230 currently expected, normally 250–300 per term, with 400 as a contingency.

**Conclusion:** one 300-student term can fit Supabase Free with a moderate number of image uploads, readable compression and controlled retained versions. It is not safe to promise that every 24-quest configuration, overlapping cohorts or many years of retained files will fit. The expected planning case below is **668 MB per term**; the high case is **2.63 GB**. The institution must confirm the remaining curriculum and retention rules before these become a production capacity commitment.

All implementation changes are local. No production records, files, policies or schema were changed. No migration, commit, push, deployment, subscription change or scheduled cleanup was performed. The previous uncommitted enrollment work is preserved alongside these changes.

## 1. Measured inventory and actual 24-slot requirements

Read-only inventory at **16:13 PHT, 6 December 2026**, using the project configured by the workspace environment: `cyjhicjpenmkgykihldm.supabase.co`.

| Measured item | Result |
|---|---:|
| Student profiles / section memberships | 3 / 3 |
| Active sections | IT242, IT243, IT245 |
| Published quest definitions | 5, all in IT242 |
| Submission attempts / measured resubmissions | 0 / 0 |
| Private `submission-evidence` objects / bytes | 0 / 0 |
| Private `profile-avatars` objects / bytes | 0 / 0 |
| Existing evidence bucket upload limit | 5,242,880 bytes, with JPEG/PNG/WebP MIME restrictions |
| Serialized five quest definitions, measured locally from inventory | 9,269 bytes |

This is a real read-only observation of the configured project, **not evidence that the reported 230 students are already represented there**. Confirm the intended production project before rollout. There are no production image-size, resubmission-rate or review-egress samples to average. Billing-dashboard egress and total PostgreSQL storage were not measured.

The application reserves 24 numbered slots per class. It does not contain an authoritative seeded curriculum of 24 completed definitions. Quests 6–24 are unassigned in the available records; the other two sections currently have no quest definitions. The unpublished requirements cannot be inferred from a numbered placeholder.

| Slot | Published title | Academic output described | Enforced RizLife evidence policy |
|---|---|---|---|
| 1 | The Making of Rizal Law — Its Struggles (p.6) | OPAC screenshot; library/community visit photos; PDF action plan; reflection in the external learning workspace | **Image AND proof link.** One image object per attempt; the full PDF/photos/reflection can remain in the authorized linked workspace. |
| 2 | The Rizal Law — Assessment (p.3) | One-minute video reel uploaded externally, with links sent for verification | **Image OR link.** No video is hosted by RizLife. The written instructions expect a video link, so the professor should confirm whether this policy should be link-only. No automatic policy change was made. |
| 3 | My Modern Hero | Photo and 150–300-word essay; JPEG/PNG output in the external gallery | **Image OR link.** The academic deliverable contains an image and writing; this does not force a second image upload to RizLife when a complete authorized link is sufficient. |
| 4 | Rizal’s Social Media Account | Labeled, text-rich digital poster, JPEG/PNG | **Image OR link.** A detailed screenshot/poster may justify the larger readability exception. |
| 5 | RIZAL IN ACTION: TASK TO ACCOMPLISH & LESSONS TO LIVE BY | Library photo(s), short reflection and external submission/Quest Card links | **Image OR link.** A complete gallery link can avoid a duplicate local image upload. |
| 6–24 | No definition available — 19 slots | Unknown | Unknown; excluded from claims about measured curriculum requirements. |

**Known five-quest range:** one mandatory RizLife image upload per student, up to five if students choose images for every optional slot. A working estimate of three image-bearing uploads among these five is an assumption, not measured behavior. If these same five assignments were given to 300 students, the low/expected/high scenarios would be approximately **44 / 182 / 564 MB**, including the respective resubmission and other-file assumptions below.

Legacy quests without `evidence_policy` support text, link or image. Configured policies currently support image/link with either/both rules; they cannot yet declare an inline text-response requirement. Existing text submissions remain supported and unchanged. Extending the configured policy/editor to text should be a separate, approved schema-and-UI change. It must not silently rewrite current requirements or force images for written work.

## 2. Existing architecture and defects addressed

Quests belong to a section and retain their stable 1–24 slot. An attempt is an append-only `submissions` row containing its evidence type, an image object path or text/link, optional `proof_link`, timestamps, review status and faculty feedback. Existing database guards serialize a student/quest pair and block a new attempt while the latest one is submitted or verified. Returned work creates another attempt; earlier rows and review events remain.

Previously the browser resized to 1,800px and tried WebP qualities 0.86/0.76/0.65, returning the first image under 600 KiB. It had no smaller average-size target. The server checked type, signature, dimensions and size. It hashed the bytes but reused only the latest returned image if its filename matched; other uploads used a new random filename. A failed submission insert deleted the newly uploaded file.

That failure deletion becomes unsafe when an object can be shared by concurrent attempts. It also cannot safely distinguish a failed database commit from a successful commit whose response was lost. The new path is immutable and never deleted as part of submission-error recovery.

### Implemented locally

- **Ordinary image:** adaptive WebP, JPEG fallback, 1,800px maximum edge, targeting at most 150 KiB, with a 300 KiB maximum. Quality steps 0.84/0.80/0.76 and optional 1,600/1,440px candidates seek a reasonable size without extreme quality degradation. Images already smaller are not enlarged.
- **Detailed text/screenshot:** explicit student option, maximum edge 2,560px, target 300 KiB, maximum 600 KiB, quality floor 0.82. A dense page can keep more bytes rather than becoming unreadable. Failure suggests cropping or an alternative approved by the teacher; it does not override an image-only requirement.
- The original file stays on the device. Canvas re-encoding omits camera EXIF/GPS metadata in the normal browser flow, corrects camera orientation and composites transparency onto white. The input limit stays 15 MiB; unusual images over 50 megapixels are rejected. No HEIC/PDF/video decoding library was added. Use a compatible image or a professor-approved external link for unsupported formats.
- The server independently validates allowed MIME type, magic signature, dimensions, byte limit and base64 input. New clients explicitly send the ordinary/detailed mode. Already-open older clients without a mode retain their previous 600 KiB/1,800px ceiling during rollout, preventing a deployment from breaking their prepared upload. The server does not perform OCR or fully re-encode client images; faculty still assess readability and academic sufficiency.
- New objects use `student-id/quest-id/sha256-<digest>.<extension>` with `upsert:false`. Identical bytes converge on one immutable object **within the same student and quest**. There is no cross-student or cross-course content-existence lookup. Authorized older hash-named objects are reused across earlier attempts, after checking that they still exist.
- A returned submission can keep its prior image by sending its submission ID. The server checks the actual student, quest, image type and object existence. It never trusts a raw image path supplied by the browser. Changing only the proof link sends no image data and performs no image upload.
- Successful but response-lost submissions replay safely when the authenticated student retries the identical payload. Different work cannot overwrite a submitted/verified attempt. Concurrent duplicate requests converge through immutable object creation and the existing database attempt guard.
- Failed insert/upload handling preserves academic evidence. A failure before a database reference is created can leave an unreferenced object. Retrying the same bytes reuses it; different abandoned uploads can accumulate. They are identified by the read-only inventory and must await an approved, reference-aware retention policy. No automatic deletion was added.

The server can validate file format and technical limits, not whether a one-pixel image proves academic completion. Verification remains an authorized faculty decision. Existing quest numbers, definitions, review rules, 24-quest certificate eligibility and earned rewards were not changed.

## 3. Student and faculty experience

Student forms now show the prepared image before submission, a readability option, preparation and actual upload progress, and inline failures. The prepared image is cached in memory for retry; retrying does not encode it again. Written/link input and the selected file stay in the form on failure. The existing modal lock and disabled submit button prevent double clicks and accidental closure while saving. A returned image can be reused explicitly; verified work remains read-only.

Faculty lists remain metadata-only. Previous attempts now expose **View evidence** and fetch that attempt through the existing authorized endpoint only when requested. History expansion alone does not fetch every image. Image elements use lazy loading and asynchronous decoding; full-size inspection remains available. Signed URLs are generated in batches, cached in a bounded in-process map for five minutes and remain valid for one hour. Authorization is checked by the calling endpoint before using this cache. Object cache-control is one hour; cache savings are not assumed in the conservative egress model. No permanent thumbnails are stored.

The existing history endpoint still requires current review access and current enrollment. A future archived/former-student assessment workspace needs an explicit historical-access policy; this iteration does not silently widen faculty permissions.

Routine student refreshes now reuse the loaded Quest Card when lightweight class metadata is unchanged. Existing quest `updated_at`, publication count, class membership and verified progress invalidate it; the existing review-event cursor still triggers a full refresh for returns/verifications. Initial loading, focus and explicit changes retain refresh behavior. No new database table, application-wide Realtime connection or polling service is introduced.

In the unchanged ten-minute virtual-clock student Overview test, the previous local Phase 0 result of 80 requests becomes **70**, with **24** when idle and zero while hidden. More significantly, the ten routine full Quest Card downloads become zero when metadata is unchanged. This avoids repeatedly transferring long instructions and evidence metadata. These are controlled tests, not measured production bandwidth savings.

## 4. Compression measurements and visual checks

Synthetic fixtures, real Edge browser processing; no student evidence was downloaded or altered. The old algorithm was reproduced on the same fixtures.

| Fixture | Original PNG | Previous algorithm | New result | Interpretation |
|---|---:|---:|---:|---|
| Photo-style image | 5,898,144 B | 260,540 B at 1,800×1,200 | **143,852 B** at 1,800×1,200 | About 45% smaller than the prior compressed result, at the same dimensions. |
| Dense text page | 1,072,122 B | 346,618 B at 1,350×1,800 | **599,538 B** at 1,800×2,400 | Larger intentionally, preserving more text detail; shows why 300 KiB should not be universal. |

Desktop encode times across runs were approximately 0.4–0.5 seconds for the photo and 0.9–1.9 seconds for the dense page. A pilot on lower-end phones with actual class evidence is needed to measure production image sizes and encoding times. The browser test confirmed JPEG fallback and EXIF orientation 6, which rotated the 200×100 input to 100×200.

The browser check captures local previews for prepared evidence, reuse of the prior image, and faculty history. The readability check used a synthetic text page.

## 5. Capacity model for 230–400 students

The remaining 19 requirements are unavailable. The following **full 24-slot scenarios are explicit planning assumptions**, not an assertion that 6, 12 or 24 uploads are actually required. They assume each student has one course attempt. A student enrolled in two sections contributes two attempts.

Formula: `unique images = students × image-bearing quests × (1 + extra-image-attempt rate × (1 − identical-image fraction))`.

Total file storage adds those images, a planning allowance of 50 KB per avatar and 5 MB for other shared/custom files. Default frame artwork and certificate PDFs are not added per student: default artwork is bundled and PDFs remain on demand. Academic PostgreSQL metadata consumes the separate database quota.

| Scenario | Image-bearing quests | Mean image | Extra image attempts | Identical images reused |
|---|---:|---:|---:|---:|
| Low | 6 | 75 KB | 10% | 50% of extra attempts |
| Expected planning case | 12 | 150 KB | 25% | 20% of extra attempts |
| High | 24 | 250 KB | 50% | 10% of extra attempts |

Decimal units: 1 MB = 1,000,000 bytes. The conservative capacity comparison treats the 1 GB allowance as 1,000 MB. Actual image controls use KiB (1,024 bytes).

| Students | Low total files | Expected total files | High total files | Expected remaining headroom |
|---|---:|---:|---:|---:|
| 230 | 125 MB | **513 MB** | 2,018 MB | 487 MB |
| 250 | 136 MB | **558 MB** | 2,193 MB | 443 MB |
| 300 | 162 MB | **668 MB** | 2,630 MB | 332 MB |
| 400 | 214 MB | **889 MB** | 3,505 MB | 111 MB |

Target an operational ceiling around **800 MB**, leaving about 20% for unexpected detailed files, retries, held evidence and other storage. The 400-student expected case fits the nominal quota but fails this headroom target. At 300 students, 12 image opportunities and the stated resubmission assumptions, a mean up to roughly **181 KB** fits the 800 MB target; a heavier detailed-document mix can exceed it. For example, two 600 KB documents plus ten 120 KB images average 200 KB and push this case to approximately **884 MB**.

Even ordinary 150 KB images on all 24 quests, with 20% additional unique versions, would require approximately **1,316 MB** including the other-file allowance. Compression alone cannot make that particular scenario fit without sacrificing quality. Prefer academically sufficient written/link evidence where the professor’s actual requirements permit it.

### Overlapping terms and long-term accumulation

For two different 300-student cohorts in the expected case:

- Old term’s evidence: 648 MB. If the next term has already uploaded all its expected evidence, combined files are approximately **1,331 MB**, including both cohorts’ avatars and one shared reserve.
- If the new term has uploaded half its expected image volume before the old term is eligible for cleanup, combined files are approximately **1,007 MB**.
- At 10% new-term image volume, combined files are approximately **748 MB**. Real overlap depends on the assessment calendar and progress, not just the enrollment count.
- Retained avatars, legal holds, unresolved disputes and history accumulate even after eligible evidence is recycled. At 900 new students/year, 50 KB retained avatars alone add about **45 MB/year**. Five years of those avatars plus one 648 MB evidence cohort and the shared allowance total roughly **878 MB**.

Therefore neither the screenshot’s illustrative 675 MB nor the expected 668 MB is a guaranteed amount available to reclaim seven days after finals. Only the unique, unheld, unreferenced, policy-eligible objects can be removed. No headroom model should assume that all prior evidence can always be deleted or that cohorts never overlap.

## 6. Faculty review egress and Free Plan sustainability

Current official Free allowances are **1 GB file storage, 500 MB database storage, 5 GB uncached egress and a separate 5 GB cached egress allowance**. The quotas are distinct; do not assume every private download can use a pooled 10 GB. Conservatively budget review downloads against uncached egress until the dashboard proves cache hits. [Supabase pricing](https://supabase.com/pricing), [egress guidance](https://supabase.com/docs/guides/platform/manage-your-usage/egress).

For two faculty views and one student view per unique image:

| Cohort | Expected image files | Faculty image egress | Faculty + student image egress |
|---|---:|---:|---:|
| 230 | 497 MB | 994 MB | 1,490 MB |
| 250 | 540 MB | 1,080 MB | 1,620 MB |
| 300 | 648 MB | 1,296 MB | 1,944 MB |
| 400 | 864 MB | 1,728 MB | 2,592 MB |

These are full-term image-transfer estimates before cache savings, not monthly billing measurements. If review traffic concentrates in one month, budget the full burst in that month. Additional reviewers, repeated failed downloads and overlapping terms multiply it. The 300-student high case would generate **7.83 GB** at three views per unique image, exceeding the uncached allowance before API traffic.

Database/API responses also consume egress. The five measured definitions serialize to 9.27 KB; extrapolating that average to 24 definitions gives about 44.5 KB **as an assumption**. Downloading that unchanged payload every minute for 300 students active 20 minutes/day on 12 days would transfer about **3.20 GB** in definitions alone. The metadata-invalidation improvement specifically avoids that recurring full-card transfer. It does not eliminate review cursors, roster metadata, initial loads, changed cards or other API/function usage. Actual dashboard usage should guide further changes.

**Assessment:** 250–300 students are a plausible Free Plan workload under the moderate scenario, with measured upload sizes, low repeated media transfer and controlled term rollover. A dense-document-heavy/all-image curriculum or overlapping retained cohorts is not assured to fit. Review real object sizes, avatar growth, uncached egress, database size and Vercel invocations during the first cohort. Upgrade discussions should follow measured limits or mandatory retention needs, rather than assuming an upgrade or indefinite free capacity now. No paid dependency, large-body opt-in, image service or new hosting infrastructure is required by these local changes.

## 7. Safe term cleanup integration — recommendations only

No cleanup worker or retention deadline is enabled. Preserve the planned **active → seven-day academic grace → archived** lifecycle, while keeping evidence retention/legal holds as separate controls. Seven days of grace is not itself authorization to destroy evidence after seven days.

Before deleting any evidence in a future approved phase:

1. Confirm the institution’s retention period, appeals/disputes policy, deadline extensions and authorized finalization role. Freeze final reviews and establish the section/course-attempt boundary.
2. Preserve immutable, private academic snapshots of the finalized original 24 quest results and review attribution, plus earned badges/titles/frames and certificate issuance/template/QR validity records. Do not delete accounts or reuse old section IDs for a new course attempt.
3. Generate a dry-run manifest of unique media objects, sizes and references across **every attempt**, including returned/history rows. Include retention holds, active attempts and any exported/reissued records that must keep the file. Do not treat “older than seven days” as sufficient eligibility.
4. Recheck references and finalization at execution time, prevent new references during the deletion transition and use the Storage API for approved object removal. Do not delete `storage.objects` rows directly. Record per-object success/failure, tombstones and retryable cleanup state. Never remove versioned certificate templates, signatures or QR records as generic “old files.”
5. Retain academic metadata and clear historical evidence messaging even when an approved media object is gone. Current-term progress must filter by section/course attempt. The student active-card query now excludes inactive sections; canonical terms, historical leaderboards and archived access remain future lifecycle work.

**Existing manual Delete class is not an archival/retention tool.** Its RPC deletes a section, cascading academic rows, and its evidence-path collector recognizes an older UUID-only filename pattern. Hash-named objects can consequently be left behind. Do not use it for term storage recycling. Retention-aware restrictions or replacement of that destructive workflow need explicit institutional review; it was not silently broadened to delete new hash-named files in this iteration.

## 8. Pending migration and security review

[`supabase/evidence-storage-safety-migration.sql`](../supabase/evidence-storage-safety-migration.sql) adds one insert-validation function and trigger. It does not rewrite existing submissions or Storage policies, remove objects or change quest definitions. Prerequisites are the existing base, collaborative-review and task-publishing migrations.

The current schema permits authenticated direct submission inserts. Server-side checks alone therefore cannot fully enforce evidence policy/reference ownership. The pending trigger rejects new image references outside the submitting student’s quest namespace or without a matching private Storage object, rejects non-HTTP(S) evidence links and enforces the existing configured image/link rule. Existing RLS, enrollment checks, attempt serialization and faculty-only verification remain authoritative. The new guard was tested together with those existing guards in disposable PostgreSQL.

Approval is required before applying this migration or deploying. Keep the previously prepared enrollment migration separate; neither was applied by this audit. Roll out the safety migration before enabling the new code in production, then deploy both existing portal projects from the same reviewed code. Retest existing clients, image modes, authorized reuse and blocked direct inserts. If the new guard rejects a legitimate legacy insert pattern, pause rollout and inspect it; never “repair” this by disabling RLS or deleting old evidence. Existing rows are preserved, so recovery should be a reviewed forward fix, not a destructive down migration.

## 9. Validation and acceptance checklist

The final automated suite passed all **237 tests** in approximately 45 seconds. Syntax checks and both local Vercel production builds passed. The faculty build took approximately 11 seconds and the student build approximately 9 seconds. Local evidence is in `.openai/evidence-audit/`. Production validation was limited to the read-only inventory.

Implemented checks include normal/detailed bounds, malformed MIME/signature/base64 input, authorized legacy hash reuse, missing image replacement, rejected cross-student/quest references, concurrent immutable upload convergence, actual handler replay/duplicate behavior, no error-path object deletion, bounded signed-URL cache/expiry/large batches, and capacity arithmetic. The safety migration was applied twice in disposable PostgreSQL and composed with existing RLS/enrollment/attempt/review triggers; old rows and two attempts referencing one file survive. Students still cannot self-verify.

Real browser checks cover prepared preview, file/link preservation after failed upload, retry without re-encoding, link-only reuse without image bytes, JPEG fallback, orientation correction, on-demand history fetch/cache, and mobile overflow. Existing task publishing/submission/faculty review and Scholar navigation browser regressions also pass. Synthetic images are not evidence that every actual document will be readable. No paid OCR/image service is used.

Before production approval:

- Obtain quests 6–24 or an institution-approved per-quest evidence matrix. Confirm whether the five existing definitions and all sections are in the intended production project. Resolve the video-link policy mismatch through the professor’s normal editing workflow.
- Test 20–50 representative, authorized photos/posters/screenshots locally, including small text, iPhone JPEG orientation, low-end Android and Safari. Confirm what constitutes an acceptable detailed exception; do not force every file under 300 KiB.
- Pilot network interruptions and a slow connection; confirm the student’s written response/link remains in the current form, a lost successful response can be retried safely, and no second academic attempt is created by a double click.
- Test two independent database sessions against a disposable/staging environment. PGlite and mocked object-storage tests establish transactional/contract behavior but are not a distributed Supabase Storage/DB race test.
- Test old and new clients through authenticated preview deployments: student-only own-quest reuse, owner/shared faculty review access, forbidden anonymous/direct inserts, returned work, verified read-only behavior and earlier evidence access. Verify public QR remains disabled by default.
- Monitor actual mean/p95/maximum object size, number of distinct retained objects per attempt, unreferenced objects, storage occupancy, egress and invocations after the pilot. Use approximately 70% as an investigation warning and 80% as a planning ceiling. Do not solve a quota alert by unapproved deletion.
- Obtain retention/archive/manual-deletion governance before any cleanup implementation. Review held objects and next-cohort overlap before assuming storage is recycled.

## 10. Changed-file map and reproduction

| Files | Purpose |
|---|---|
| `src/server/evidence-storage.mjs` | Validation, private scoped content addressing, history reuse and bounded signed-URL cache. |
| `src/server/app.mjs`, `src/server/evidence-policy.mjs` | Safe submission/replay integration, reusable-image validation, history metadata, active-section card filtering and lightweight quest revision. |
| `public/evidence-upload.js`, `public/app.js`, `public/task-evidence.js`, `.css`, `public/portal-loader.js` | Prepared preview, readable modes, real upload progress, retry/reuse, lifecycle cleanup of preview URLs and script loading. |
| `public/faculty-workspace.js`, `public/faculty-pages.js` | On-demand historical evidence with existing permission checks. |
| `public/live-sync.js`, `public/review-sync.js`, corresponding tests | Avoid full-card downloads on unchanged routine metadata refresh. |
| `supabase/evidence-storage-safety-migration.sql` | Pending non-destructive direct-insert hardening. |
| `scripts/audit-evidence-readonly.mjs` | Bounded inventory of configured quests and aggregate object/attempt metadata; no image downloads or mutations. |
| `scripts/estimate-evidence-capacity.mjs`, `tests/evidence-capacity.test.mjs` | Reproducible assumptions and capacity/egress calculations. |
| `scripts/check-evidence-browser.mjs`, `tests/evidence-storage.test.mjs` | Browser benchmarks and storage/permission/concurrency regressions. |
| `package.json`, `scripts/build-enrollment-local.mjs` | Check commands and optional isolated local build output directory. No evidence dependency added. |
| This report | Findings, limitations and acceptance gates. |

Run `npm test`, `npm run check`, and `node scripts/estimate-evidence-capacity.mjs`. The read-only inventory script needs the existing server environment and should be run deliberately, not on every page load or scheduled by default. Browser checks require the existing isolated `preview-workspace.mjs` fixture plus Playwright/Edge settings used in prior QA. Both portal Build Output API builds are local; their creation is not a deployment.
