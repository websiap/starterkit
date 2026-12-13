# Installer handoff

Read with `AGENTS.md` and `AGENTS.project.md`. Updated 2026-12-13.

## Where the work stands

- **UI/UX improvement initiative (uncommitted, not started):** full audit written down as [ui-ux/SPEC.md](./ui-ux/SPEC.md) and [ui-ux/PLAN.md](./ui-ux/PLAN.md) covering user desktop/mobile UX (Phases 1–4), admin UX (Phase 5), starter mobile-native & signup fixes on `main` (Phase 6), and real-device verification (Phase 7). Three open decisions (`D1`–`D3` in `SPEC.md` §8) await user confirmation before Phases 2, 4, and 6.
- **Latest pushed code (not yet deployed):**
  - Catalog card package size (`Offer.packageBytes` in `releases.ts`, `releaseSize` in `contract.ts`).
  - Accounts page (`/app/akun`), browser-encrypted token vault, and GraphQL resource usage (`Pemakaian` tab and `/app/akun?id=`): see [accounts-usage-vault.md](./accounts-usage-vault.md). All phases built and passing `bun run check` / `bun run test`, not yet tested in a browser or against a real Cloudflare account.
  - Rate Limiting bindings, `client/_headers` & `client/_redirects` asset rules, large asset manifests (>512 KB via `/api/relay/upload`), and Workers AI / Vectorize index support: built and tested in `deploy.test.ts` / `relay.test.ts` / `installations.test.ts`, not yet deployed.

## What is next

Two independent tracks:

1. **UI/UX improvements (current focus):**
   - Start [ui-ux/PLAN.md](./ui-ux/PLAN.md) **Phase 1 (Quick Wins)** on `usecase/installer` (no open decisions block Phase 1: `mobileNav`, `PasswordInput`, token-forget confirmation, missing `Batal` buttons, 360 px overflow fixes in `Tabs.tsx` & `Releases.tsx`, `beforeunload` in `Installer.tsx`, heading scale, SPA `theme-color`).
   - Confirm `D1` (SPA brand palette alignment), `D2` (`Backup` + `Kit` tab merge vs 7 sticky tabs), and `D3` (`/signup?next=` auto-sign-in on `main`) before Phases 2, 4, and 6.
2. **Pre-deploy & real Cloudflare account checks (before next deploy):**
   - **Blocker:** allow `vectorize.write` **and** `account-analytics.read` on the Cloudflare OAuth client before deploying (`DEPLOY.md` §3), or every OAuth sign-in fails with `invalid_scope`.
   - Browser + real-account verification:
     - `/app/pasang` catalog card size (e.g., `wilayah` v0.4.0 showing ~"paket 6 MB") and real `wilayah` install (`ratelimit` binding + `assets.config._headers` + 11,151-file manifest).
     - `/app/akun` browser flow (create vault, unlock on second profile, change passphrase, reset, legacy `localStorage` migration) and compare usage figures (especially Durable Objects GB-seconds) against the Cloudflare dashboard.
     - Check whether `vectorize` short key in `apiTokenLink()` preselects `Vectorize: Edit` on Cloudflare's token page, plus real Vectorize index + metadata index creation timing, backup export timing, R2/KV/Zone probes, and OAuth return to a sheet tab.

## What exists

- **Public:** `/` landing page (`landing/Landing.tsx`, `landing.css`, loaded via `src/project/head.tsx`).
- **Member (`/app`):** `Aplikasi saya` launcher + app detail sheet (`?view=<id>&tab=` with `AccountBar`, Ringkasan + Uninstall danger zone, Perbarui, Pemakaian, Domain, Backup, Kit, Admin); `/app/pasang` installer; `/app/akun` Cloudflare accounts, token vault, and account usage (`/app/akun?id=`). `/app/domain`, `/app/kit`, `/app/recover`, and `/app?akun=1` redirect to their current homes.
- **Admin (`/admin`):** Dashboard, Rilis (`/admin/rilis`, manual pin or *Ikuti rilis terbaru*), Pemasangan (`/admin/pemasangan`), plus starter `Sistem` pages (Users, Settings, Backup).
- **Docs map:** [accounts-and-releases.md](./accounts-and-releases.md), [accounts-usage-vault.md](./accounts-usage-vault.md), [DEPLOY.md](./DEPLOY.md), [ui-ux/SPEC.md](./ui-ux/SPEC.md), [ui-ux/PLAN.md](./ui-ux/PLAN.md).

## Good to know

- Run `bun run check`, `bun run test` (never `bun test`), and `bun run init-project --check` after changes on this branch.
- Respect `main` vs `usecase/installer`: starter UI edits (Phase 6 of `ui-ux/PLAN.md`) must be done in `/home/fadlee/Projects/websiap-starterkit` on `main`, tested with `bun run check-branches`, then synced via `bun run sync-main`.
- Port 8787 may be occupied locally; pass `-- --port 5199` to `bun run dev` if needed. Local dev account: `admin` / `Password123!@#`.
- Mobile-native behaviors (sticky hover, tap highlight, iOS 16 px input zoom, safe-area insets, Android keyboard resize, overscroll chaining) cannot be reliably verified in Chrome device emulation — test on a physical phone over LAN IP in Phase 7.
