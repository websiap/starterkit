# Handoff: PosJaga (`usecase/posjaga`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), and [PLAN.md](./PLAN.md) (step status).

## Where things stand (2027-01-01)

- Release **0.2.3** is prepared locally on `usecase/posjaga` (synced with starter `main`). Nothing is pushed, tagged, or
  deployed. Latest remote tag is `posjaga/v0.2.2`.
- Enabled mobile cards (`mobileCards`) on the three admin tables below `sm` (640 px):
  - `src/features/posjaga/admin/Guests.tsx`: custom card showing name, inside/exited badge, Jenis, Menginap, Datang, and
    `Catat keluar`.
  - `src/features/posjaga/admin/Incidents.tsx`: custom card showing full wrapped description (no truncate), status badge,
    Lokasi, Petugas, and Waktu.
  - `src/features/posjaga/admin/Reports.tsx`: default card with `flex-wrap` on the `Isi` cell so the `Ada temuan` badge
    wraps cleanly.
- Added `## 0.2.3` at the top of `src/project/release-notes.md`. No new migrations since `posjaga/v0.2.2`.
- Desktop tables (`>= 640 px`) are unchanged.
- Earlier browser checks are done (PLAN, log); real phones are not checked yet.

## Next

1. Review the local commits, release notes, and `src/project/installer.json`, then tag and push `posjaga/v0.2.3` when
   approved.
2. Real phones (PLAN 6.2).
3. Deploy when the user asks. R2 must be enabled on the Cloudflare account.

## Good to know

- Push and tag only when the user asks.
- Local accounts: `admin` (password in `AGENTS.md`), officers `budi` (PIN 904173) and `agus` (PIN 628471). Local data
  only.
- Offline checks need `bun run preview`, not `bun run dev` (the service worker is for production builds only). Do not
  run both at the same time.
- The default icon is `public/favicon.ico`, drawn from `docs/posjaga/icon.svg`; `docs/posjaga/icon.png` is ready for
  uploading in "Logo & aplikasi".
- Location, microphone, and camera trigger browser permission prompts; allow location and microphone for the dev address
  before running checks that use them.
- `src/features/auth/admin/Users.tsx` uses `roleTitle()`, `StatusBadge`, and `mobileCards` from the starter. Some
  starter helper copy still uses `member` (for example the `auth.confirmAdminChanges` setting description and the
  Google-only subtitle).
