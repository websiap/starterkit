# Handoff: PosJaga (`usecase/posjaga`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), and [PLAN.md](./PLAN.md) (step status).

## Where things stand (2026-12-30)

- Release **0.2.2** is prepared locally on `usecase/posjaga` (synced with starter `main` `38c03d5139`). Nothing is pushed,
  tagged, or deployed. Latest remote tag is `posjaga/v0.2.1`.
- Added `src/project/release-notes.md` (`## 0.2.2`) and `src/features/posjaga/upgrade.test.ts` covering the 4 starter
  migrations added since `posjaga/v0.2.1`: `auth_0006_verified_emails`, `auth_0007_google_waiting`,
  `mcp_0003_native_clients`, and `mcp_0004_token_names`.
- No changes in `src/features/posjaga/` application code or `src/project/config.ts` since `posjaga/v0.2.1`.
- Browser checks from earlier sessions are done (PLAN, log); real phones are not checked yet.

## Next

1. Review the local commits, release notes, and `src/project/installer.json`, then tag and push `posjaga/v0.2.2` when
   approved.
2. Real phones (PLAN 6.2).
3. Deploy when the user asks. R2 must be enabled on the Cloudflare account.

## Good to know

- Push on `origin` is disabled in this checkout (`file:///push-dimatikan/...`) on purpose.
- Local accounts: `admin` (password in `AGENTS.md`), officers `budi` (PIN 904173) and `agus` (PIN 628471). Local data
  only.
- Offline checks need `bun run preview`, not `bun run dev` (the service worker is for production builds only). Do not
  run both at the same time.
- The default icon is `public/favicon.ico`, drawn from `docs/posjaga/icon.svg`; `docs/posjaga/icon.png` is ready for
  uploading in "Logo & aplikasi".
- Location, microphone, and camera trigger browser permission prompts; allow location and microphone for the dev address
  before running checks that use them.
- `src/features/auth/admin/Users.tsx` now uses `roleTitle()` for table badges, filter options, and role dialogs, though
  some starter helper copy still uses `member` (for example the `auth.confirmAdminChanges` setting description and the
  Google-only subtitle).
