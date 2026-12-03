# APC Microsoft student sign-in

RizLife uses the Supabase Azure provider and a server-side PKCE code exchange. The server checks the Microsoft issuer and the identity that Supabase verified, including the exact `@student.apc.edu.ph` email suffix and Microsoft's verified email domain claim. The school address must be the email Microsoft returns for the authenticated account. It is read-only in RizLife. Faculty continue to sign in with email and password.

The application records the verified Supabase session and binds the account to the issuing Microsoft tenant and stable Entra object ID. API authorization and Supabase row-level security require this session for students. Existing profiles and enrollments retain their Supabase user ID when Supabase links the verified school email to the same Auth user. New students submit a valid invitation code and remain pending until approved. Conflicting enrollment records require staff review.

## Microsoft Entra

1. Use your existing **Rizlife** app registration. Copy its **Application (client) ID** from **Overview**. The screenshot shows `32458d63-8a65-4e81-a953-23e0967f18dd`.
2. Keep **Supported account types** set to **Accounts in any organizational directory and personal Microsoft accounts**. The portal may summarize this as **All Microsoft account users**.
3. Under **Authentication**, add a **Web** redirect URI. Copy the exact **Callback URL (for OAuth)** shown in the Supabase Azure provider panel. For the project in the screenshot, it is `https://cyjhicjpenmkgykihldm.supabase.co/auth/v1/callback`. Leave implicit grants and public client flows disabled.
4. Open **Manifest**. If the manifest has `"optionalClaims": null`, replace that property with the `optionalClaims` property from this example. If it already has other claims, add the two entries to `idToken` and preserve the existing entries. Save the manifest and start a fresh Microsoft sign-in from RizLife. Manifest changes take effect through Entra and require no Vercel redeploy. If APC restricts consent for school-managed accounts, its administrator may need to approve the app. [Supabase Azure setup guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure#guarding-against-unverified-email-domains)

   ```json
   {
     "optionalClaims": {
       "idToken": [
         {"name": "email", "source": null, "essential": false, "additionalProperties": []},
         {"name": "xms_edov", "source": null, "essential": false, "additionalProperties": []}
       ],
       "accessToken": [],
       "saml2Token": []
     }
   }
   ```

5. Under **Certificates & secrets**, create a client secret. Copy its **Value** directly into the Supabase dashboard. Record its expiration in your credential manager and rotate it before expiry.

## Supabase and Vercel

1. Try the full setup on a staging project first. In Supabase SQL Editor, run [the migration](../supabase/student-microsoft-auth-migration.sql) after the existing schema and migrations. If you already ran an earlier version of this file, run this updated file again. An existing activation row stays active.
2. In **Authentication → Hooks**, select `public.rizlife_student_access_token_hook` as the **Custom Access Token** hook. If the project already has a custom access token hook, integrate the policy into that hook and test both behaviors before replacing it.
3. In **Authentication → URL Configuration**, set the Site URL to your canonical origin (for example, `https://rizlife-quest-card.vercel.app`). Add the exact application callback `https://rizlife-quest-card.vercel.app/api/auth/microsoft/callback` to the redirect allowlist. Keep the existing `/accept-invite` entry. Use exact staging or localhost callbacks for their own environments.
4. In **Authentication → Sign In / Providers → Azure**, enter the **Application (client) ID** and the client **Secret Value**. Set **Azure Tenant URL** to `https://login.microsoftonline.com/common`. Keep **Allow users without an email** off. Enable Azure at cutover after the hook and database policy are configured. Leave new users allowed so Supabase can create first-time APC Auth accounts.
5. For cutover, run the SQL below and set `MICROSOFT_STUDENT_SIGN_IN=true` in Vercel. If you previously set `APC_MICROSOFT_TENANT_ID`, remove it once the new variable is set. Set `APP_URL` to the canonical origin without a trailing slash, then redeploy. Coordinate the changes in one release window. Once enabled, existing student password sessions must sign in again with Microsoft. Enter the Microsoft secret directly in Supabase.

   ```sql
   insert into public.student_microsoft_settings (singleton)
   values (true) on conflict (singleton) do nothing;
   ```

## Live acceptance checks

- Sign in on a phone and a laptop with a verified APC student account. Verify name prefill, a read-only school email, invalid invitation code handling, and pending approval for a brand-new student.
- Sign in as a pre-enrolled student using the same email. Check that the existing section and submissions still appear and that the Auth user ID is the same. Test a pre-enrolled account without a Student ID and confirm that setup preserves the enrollment.
- Approve a pending student through the faculty workspace and check that the student can enter. Verify rejected students remain blocked and duplicate IDs produce a recoverable error.
- Sign in with a Microsoft account whose returned email is `@outlook.com` or another non-APC domain. Verify that RizLife refuses sign-in and profile setup. Also check an unverified school email. Cancel a Microsoft prompt and retry.
- Check faculty password login, student logout, session refresh, and the blocked workspace shown to a student with incomplete setup. Use staging records and accounts for these checks.
