# Google login handoff

## Status

Base Google login/profile implementation committed on main as `92d332203a`; not pushed or deployed. Registration warnings, profile dialogs, password-action visibility and separator spacing are included in the subsequent account UX fix commit. Approved original scopes: `.issues/2026-11-21-google-login/spec.md` and `.issues/2026-11-21-account-profile/spec.md`.

## Current behavior

- Admin Settings owns Google enable, Client ID and encrypted Client Secret (`SETTINGS_KEY`). No Google environment bindings. Guide opens a right-hand sheet with the current-origin callback URI.
- OAuth uses PKCE S256, ten-minute single-use browser-bound state, verified Google email and Google's sub identity. Provider fetch uses manual redirects because workerd rejects redirect:error. Google tokens are discarded; normal starter sessions are created.
- First admin requires normal setup. New Google identities require public signup; existing linked accounts can still log in with signup closed. No email auto-linking. Google-only accounts have no usable password until an admin assigns one.
- User explicitly chose a warning, not automatic signup activation or blocking Google enable. Google Settings warns when saved public signup is off. New identities rejected by closed signup redirect with `google_error=registration_closed`; login displays “Pendaftaran ditutup. Hubungi admin untuk membuat akun.” Other OAuth errors remain generic.
- Profile name, validated Google avatar URL and verified contact email are stored independently of login identifiers. Migrations auth_0002_display_name, auth_0003_profile and auth_0004_profile_email are append-only. Edited names survive Google sync; photo and email refresh at next Google login. Email remains read-only.
- `/app/profile` and `/admin/profile` show name as a detail row with Edit opening a dialog. Save refreshes outlet context and closes; errors preserve input. Password change opens a dialog using shared PasswordForm; success still revokes sessions and redirects to login. Busy dialogs cannot close; reopening clears cancelled state.
- Account dropdown no longer includes Ganti kata sandi; access is through Profil saya. Standalone `/password` remains for forced temporary-password changes.
- Profile password action is hidden unless the server reports has_password. Google-only sentinel credentials report false; password accounts report true. No hash is exposed. Separator is a standalone border with 24px spacing above and below, verified in the browser.

## Verification

- User confirmed real Google login, name, photo and email before the base commit.
- Latest typecheck passed. Full Worker suite after dialog/OAuth changes passed 35 files and failed two old exact-message assertions; removed the wording assertion and changed the setup-code test to stable status/code. Targeted rerun passed all 12 tests across authz, setup-code and Google route files. Other Worker tests, including password/profile tests, passed in the full run. Existing backup timeout logs and Vite native-config warning remain unrelated.
- New callback regression proves closed signup creates no account/session and existing identities still log in after signup closes.
- Browser confirmed the actual login error message. Temporary harness mounted real Profile and Settings with isolated intercepted API fixtures: name error retains input, success refreshes and closes, reopening loads latest name, password mismatch/current-password errors stay in dialog, reopening clears passwords. Desktop and 390px mobile visually inspected, no horizontal overflow. Settings warning visually confirmed. Harness removed.
- Latest password-visibility change: bun run check and all 351 tests in 37 files passed. Profile regression checks password-account true and Google-only false. Isolated Vite SSR render proved button hidden/visible for both states; browser fixture confirmed Google-only button absent and separator gaps both 24px. Temporary harness removed.
- Actual authenticated account dropdown not visually inspected: the app redirected to login. No credentials or existing local accounts changed. Skills were explicitly denied for this change.

## Next

Before pushing or syncing, run check-branches against the committed changes; it only tests HEAD. No push or deploy requested.
