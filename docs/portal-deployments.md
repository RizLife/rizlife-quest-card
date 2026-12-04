# RizLife portal deployments

The Student Portal and Faculty Portal build from the same repository root and use the same Supabase project. Each Vercel project sets `RIZLIFE_PORTAL` server-side. The public application learns the mode from its same-origin session endpoint and loads the workspace assets for the authenticated role. The API checks both deployment mode and account role. Supabase policies and ownership checks continue to control access to individual records.

The current `rizlife-quest-card.vercel.app` project uses `combined` by default. Keep that project, its environment variables, and its Supabase redirect entries in place during rollout. Existing accounts, enrollments, submissions, and approval requests stay in the shared database. Users sign in again on the new hostname because each origin has its own session cookies.

## Vercel and GitHub

Import `RizLife/rizlife-quest-card` into two Vercel projects in the same account. Select `main` as each production branch. Set the root directory to the repository root, use the **Other** framework preset, and keep the automatic npm install. There is no frontend build command. Static files come from `public`, serverless requests use `api/index.mjs`, and `vercel.json` supplies the workspace rewrites. The existing `package.json` declares the Node version. Reserve `rizlife-student.vercel.app` and `rizlife-faculty.vercel.app` on their respective projects.

Set these project-scoped variables in **Production**.

| Variable | Student project | Faculty project |
| --- | --- | --- |
| `RIZLIFE_PORTAL` | `student` | `faculty` |
| `APP_URL` | `https://rizlife-student.vercel.app` | `https://rizlife-faculty.vercel.app` |
| `STUDENT_PORTAL_URL` | Omit | `https://rizlife-student.vercel.app` |
| `SUPABASE_URL` | Existing project URL | Same project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Existing publishable key | Same publishable key |
| `SUPABASE_SECRET_KEY` | Existing server key | Same server key |
| `OPENROUTER_API_KEY` | Omit | Existing faculty Ask Rizal key |

Dedicated Student Portal mode requires Microsoft sign-in automatically. The existing `MICROSOFT_STUDENT_SIGN_IN` setting only controls combined mode. Faculty sign-in uses the existing password accounts. The Faculty Portal builds invitation links on `STUDENT_PORTAL_URL`.

For local development, run `npm start` in separate terminals with `RIZLIFE_PORTAL=student` or `RIZLIFE_PORTAL=faculty` set in the terminal environment. Use different `PORT` and matching `APP_URL` values. Keep test sign-ins separate by using different browser profiles or different hostnames because cookie scope ignores ports.

## Supabase and Entra

In **Supabase → Authentication → URL Configuration**, add these exact production redirect URLs alongside the existing entries.

- `https://rizlife-student.vercel.app/api/auth/microsoft/callback`
- `https://rizlife-student.vercel.app/accept-invite`

Keep the current Supabase Site URL during testing. Only the Student Portal starts Microsoft OAuth. The Entra Web redirect remains the existing Supabase `/auth/v1/callback`, so it does not need a second redirect. Keep the existing Entra email claims, Azure provider, Supabase Custom Access Token hook, and student policy activation from the [Microsoft sign-in guide](microsoft-student-auth.md).

This split adds no SQL migration. Both new projects use the existing Microsoft session policies, faculty class-sharing policies, and active-role requirements. Existing clients refresh via the current visible-tab polling. Cross-origin updates appear on focus or the next polling interval. Same-origin tabs also notify each other immediately.

## Cutover checks

1. Check `/api/auth/options` on both new origins. Expect `student` and `microsoftStudentSignIn: true` on the Student Portal, and `faculty` and `microsoftStudentSignIn: false` on the Faculty Portal.
2. Sign in as an existing APC student and an existing teacher in separate browser windows. Use a new student test account to verify profile setup, class-code approval, and access after approval. Check wrong-role sign-in and expired sessions.
3. With an authorized test class, publish a quest in the Faculty Portal, submit evidence through the Student Portal, then review the submission in the Faculty Portal. Verify the student sees the review on focus or refresh. Check a shared class and Ask Rizal with an authorized teacher.
4. Check that no faculty registration is offered and no faculty navigation or Ask Rizal appears for students. Verify `/api/assistant` on the student origin and `/api/student/card` on the faculty origin refuse access. Test logout on each origin.
5. Keep directing users to the combined site until both new origins pass these checks. Keep earlier invitation links and redirect entries available during the transition.
