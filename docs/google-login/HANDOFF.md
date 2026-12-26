# Google login handoff

## Status

Working on main. Google login/profile `92d332203a`, account UX `0006893736`, admin identity/generator `806e10887a`, Google-only mode `a36cd8a930`, and Google button logo `a76932c166` were pushed to origin/main. Actual login browser screenshot and DOM confirmed the decorative 20px logo and unchanged accessible label; typecheck and all 360 tests passed. No deployment requested. Cross-branch checks originally passed 11/13 projects. Local usecase/catatbareng and usecase/resto now merge this main commit and pass identity/core-edit checks, typecheck, and their full suites (350 passed/15 skipped and 565 passed respectively). Repairs remove a wording-only assertion and cap resto's test script at two workers. User requested committing and pushing both repairs and this status update. Resto's slowest test still approached the five-second timeout; exact evidence and limits are in its project handoff.

Read `.issues/2026-11-21-google-only/spec.md` for the approved behavior and `plan.md` there for implementation status, verification and UI delivery gate. Earlier scopes remain in `.issues/2026-11-21-google-login/` and `.issues/2026-11-21-account-profile/`.

## Current behavior

- Admin Settings owns Google enable, Client ID and encrypted Client Secret (`SETTINGS_KEY`). Configuration guide opens a right-hand sheet with this origin's callback URI.
- OAuth uses PKCE S256, ten-minute single-use browser-bound state, verified Google email and sub identity. Provider requests use manual redirects for workerd compatibility. Tokens are discarded; starter sessions are created. No email auto-linking.
- Public `auth.loginMode` defaults to `password` (old behavior). `google-only` limits password login/registration/change/reset/account creation to admins. A plugin may still make and sign in members without a password (`insertAccount` with `NO_PASSWORD`). Google member signup still follows `auth.publicSignup`. First-admin setup and admin recovery remain password-based.
- Google-only activation validates enabled Google, Client ID and decryptable secret atomically. Google cannot be disabled or its credentials cleared until mode switches back. Activation ends member sessions without deleting credentials or accounts. Existing Google members' temporary-password flags are ignored in this mode, not erased, so switching back restores the requirement.
- `/login` in Google-only mode shows Google and the admin link; `/login?admin=1` shows admin credentials. Safe next/back navigation is preserved. `/signup` redirects to login; member `/password` redirects to app. Availability loading/error/retry and closed-registration messages are explicit.
- In Google-only mode the admin users page adds a member by Google email (`auth_google_waiting`; the first Google login with that address takes the account over, also while signup is closed) and an admin with a temporary password, and hides member password reset. Member profile hides password change even if a stored password exists. Default mode retains existing controls. Password-only members have no login path in the new mode; warning shown before save.
- Names, photos and verified contact email are stored independently of login identifiers (`display_name`, `avatar_url`, `profile_email`). Edited names survive Google sync; photo/email refresh next login. Profile edits use dialogs; email is read-only. Admin lists/dialogs show name/email, searchable by name/email/internal username. Reset dialog generates visible random temporary passwords without saving until submission.

## Verification

- User previously confirmed real Google login, name, photo and email.
- Latest typecheck passed. Full Worker run: original 352 tests passed; six new tests had one incorrect 200/201 creation expectation. Corrected and added unreadable-secret coverage; targeted seven-test mode suite passed. Full run therefore was not all-green in one invocation; see plan for exact evidence. Existing Vite native-config and backup timeout-test messages remain.
- UI scan: five changed UI files, zero failures/warnings. Real component fixtures in an isolated local Vite server exercised login/admin/settings/users/profile, including Google failure+retry, unavailable/closed signup, setup/default mode, safe next, hidden member password actions and admin-only creation. Desktop and 390px screenshots inspected; no login overflow. No real Google authorization repeated or account/settings writes made.
- Used user's main Ego tab with permission, restored it to localhost:5173 admin settings (login redirect) and returned control. QA server/files removed. UI/flow review found no blockers; policy review found a settings-save race. Activation now rechecks the saved secret snapshot inside its commit transaction; a deterministic regression reproduced the prior stale-secret activation.
- Final race-fix verification: typecheck and all 33 tests across Google-only policy, settings secrets and settings routes passed. The eight mode-policy tests include concurrent secret deletion and preserve member sessions on rejected activation. No remaining review blockers.
- No plugin/filter/slot contract added; no new dependencies or migrations. Cross-branch checker only tests committed HEAD; do not use it to claim uncommitted verification.

## Next

Branch repair status lives in `docs/catatbareng/HANDOFF.md` and `docs/resto/HANDOFF.md` in their respective worktrees. Before enabling Google-only on a real deployment, review password-only members; configure/save Google first, select Google-only in Akun & Login, then add members by Google email on the users page, or open public signup only if anybody with a Google account may become a member. No automatic linking to password accounts; `accountPerEmail` (off by default) joins a new Google identity only to a member account that proved the same email (README, "One account per verified email").
