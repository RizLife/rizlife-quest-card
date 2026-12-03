# APC Microsoft student sign-in

RizLife uses the Supabase Azure provider and a server-side PKCE code exchange. The server reads the signed Microsoft identity information that Supabase stores on the Azure identity. It checks the APC issuer and tenant, tenant membership, verified email domain ownership, and the exact `@student.apc.edu.ph` email suffix. The provider email is read-only in RizLife. Faculty continue to sign in with email and password.

The application records the verified Supabase session and binds the account to the stable Entra object ID. API authorization and Supabase row-level security require this session for students. Existing profiles and enrollments retain their Supabase user ID when Supabase links the verified school email to the same Auth user. New students submit a valid invitation code and remain pending until approved. Enrollment and submission records are never merged by a student-entered ID. A conflict needs staff review.

## Microsoft Entra

1. Ask APC IT to confirm the Directory (tenant) ID that owns `student.apc.edu.ph` and that the **Rizlife** registration belongs to that tenant. The screenshot shows client ID `32458d63-8a65-4e81-a953-23e0967f18dd` and directory ID `9e0833d1-bdc3-4252-80a4-a7b3f2b39d6c`. Use those values only if APC confirms they belong to the intended registration and tenant. If necessary, have APC IT create the registration in the correct directory.
2. Set **Supported account types** to **Accounts in this organizational directory only (Single tenant)**. The screenshot currently shows **All Microsoft account users**.
3. Under **Authentication**, add a **Web** redirect URI. Copy the exact **Callback URL (for OAuth)** shown in the Supabase Azure provider panel. For the project in the screenshot, it is `https://cyjhicjpenmkgykihldm.supabase.co/auth/v1/callback`. Leave implicit grants and public client flows disabled.
4. Under **Token configuration**, add `email`, `acct`, and `xms_edov` as optional **ID token** claims. `acct` must identify an APC tenant member and `xms_edov` must confirm domain ownership. If APC uses group-based enterprise app assignment or admin consent, have APC IT assign the student group and approve the app as required.
5. Under **Certificates & secrets**, create a client secret. Copy its **Value** directly into the Supabase dashboard. Record its expiration in your credential manager and rotate it before expiry.

## Supabase and Vercel

1. Try the full setup on a staging project first. In Supabase SQL Editor, run [the migration](../supabase/student-microsoft-auth-migration.sql) after the existing schema and migrations. It leaves the verification policy inactive until a confirmed tenant is inserted.
2. In **Authentication → Hooks**, select `public.rizlife_student_access_token_hook` as the **Custom Access Token** hook. If the project already has a custom access token hook, integrate the policy into that hook and test both behaviors before replacing it.
3. In **Authentication → URL Configuration**, set the Site URL to your canonical origin (for example, `https://rizlife-quest-card.vercel.app`). Add the exact application callback `https://rizlife-quest-card.vercel.app/api/auth/microsoft/callback` to the redirect allowlist. Keep the existing `/accept-invite` entry. Use exact staging or localhost callbacks for their own environments.
4. In **Authentication → Sign In / Providers → Azure**, use the confirmed **Application (client) ID**, the client **Secret Value**, and `https://login.microsoftonline.com/<APC-TENANT-ID>` as the **Azure Tenant URL**. Keep **Allow users without an email** off. Enable Azure at cutover after the hook and database policy are configured. Keep other social providers and manual identity linking disabled for this flow. Leave new users allowed so Supabase can create first-time APC Auth accounts.
5. For cutover, insert the confirmed tenant in the database and set the same `APC_MICROSOFT_TENANT_ID` in Vercel's production environment. Set `APP_URL` to the same canonical origin without a trailing slash, then redeploy. Coordinate the changes in one release window. Once enabled, existing student password sessions must sign in again with Microsoft. The Microsoft secret belongs only in Supabase. Existing Supabase server credentials remain in the Vercel environment.

   ```sql
   insert into public.student_microsoft_settings (tenant_id)
   values ('<APC-TENANT-ID>'::uuid);
   ```

## Live acceptance checks

- Sign in on a phone and a laptop with a verified APC student account. Verify name prefill, a read-only school email, invalid invitation code handling, and pending approval for a brand-new student.
- Sign in as a pre-enrolled student using the same email. Check that the existing section and submissions still appear and that the Auth user ID is the same. Test a pre-enrolled account without a Student ID and confirm that setup preserves the enrollment.
- Approve a pending student through the faculty workspace and check that the student can enter. Verify rejected students remain blocked and duplicate IDs produce a recoverable error.
- Verify that personal accounts, guests, other tenant members, and users without a verified APC student email are refused. Cancel a Microsoft prompt and retry.
- Check faculty password login, student logout, session refresh, and the blocked workspace shown to a student with incomplete setup. Use staging records and accounts for these checks.
