# Installer handoff

Read with `AGENTS.md` and `AGENTS.project.md`. Updated 2026-12-13.

## Where the work stands

- **UI/UX improvements — Phases 1–5 done on `usecase/installer` (committed locally, not yet pushed):** see [ui-ux/SPEC.md](./ui-ux/SPEC.md) and [ui-ux/PLAN.md](./ui-ux/PLAN.md) for every task and commit log.
  - Enabled `mobileNav` bottom bar for both `/app` and `/admin`, added `PasswordInput` everywhere, added confirmation dialogs for forgetting tokens, fixed 360 px overflows, redesigned `/app` tiles & sticky sheet tabs, turned `/app/pasang` into a progressive wizard with catalog filters/progress bar/copy URL, upgraded `/app/akun` & `Usage` with mobile cards and plain-Indonesian quota summary, polished `landing.css` touch/hover rules, and upgraded `/admin` (KPI dashboard + health checklist, `FormSheet` releases editor, filterable mobile-ready installations).
  - Verified with `bun run check`, `bun run test` (60/60 files, 577 passed), `bun run init-project --check`, and a Playwright Chromium sweep at `360×800` & `1280×800` (light & dark, zero errors, zero horizontal overflow).
- **Previously pushed code (not yet deployed):**
  - Catalog card package size (`Offer.packageBytes` in `releases.ts`, `releaseSize` in `contract.ts`).
  - Accounts page (`/app/akun`), browser-encrypted token vault, and GraphQL resource usage (`Pemakaian` tab and `/app/akun?id=`): see [accounts-usage-vault.md](./accounts-usage-vault.md).
  - Rate Limiting bindings, `client/_headers` & `client/_redirects` asset rules, large asset manifests (>512 KB via `/api/relay/upload`), and Workers AI / Vectorize index support.

## What is next

1. **UI/UX Phase 6 (`main` starter → `bun run sync-main`):**
   - Work in `/home/fadlee/Projects/websiap-starterkit` on `main` (see [ui-ux/PLAN.md](./ui-ux/PLAN.md) Phase 6): `viewport-fit=cover` + `interactive-widget=resizes-content` in `src/renderer.tsx`, mobile-native CSS baseline in `src/ui/style.css`, `overscroll-contain` in sheets/drawers, `Button` press feedback & explicit transitions, snappier `Sheet`/`Dialog` timing + 44 px close button hit area, `CommandPalette` 16 px input, and `/signup?next=` continuity (confirm Open Decision `D3` first).
   - Also check Open Decisions `D1` (optional SPA brand color alignment in `src/project/head.tsx`) and `D2` (whether to keep 7 sticky tabs or merge Backup + Kit in `AppSheet`).
2. **UI/UX Phase 7 (populated-data & real-phone checks):**
   - Verify populated AppSheet, Domain stacked form, Usage mobile cards, Releases `FormSheet` icon picker, and Installations filters with real/seeded releases and installations.
   - Test on physical Android Chrome and iOS Safari over LAN IP once Phase 6 is synced.
3. **Pre-deploy & real Cloudflare account checks (before next deploy):**
   - **Blocker:** allow `vectorize.write` **and** `account-analytics.read` on the Cloudflare OAuth client before deploying (`DEPLOY.md` §3), or every OAuth sign-in fails with `invalid_scope`.
   - Real-account verification: `wilayah` install (`ratelimit` binding + `assets.config._headers` + 11,151-file manifest + catalog "paket 6 MB"), `/app/akun` vault + usage figures vs Cloudflare dashboard (especially DO GB-seconds), `vectorize` short key in `apiTokenLink()`, Vectorize index + metadata index timing, backup export timing, R2/KV/Zone probes, and OAuth return to a sheet tab.

## What exists

- **Public:** `/` landing page (`landing/Landing.tsx`, `landing.css`, loaded via `src/project/head.tsx`), with capability-gated hovers and mobile-native touch rules.
- **Member (`/app`):** `Aplikasi saya` launcher (1-col phone cards with explicit actions, onboarding card, `Skeleton` loaders) + app detail sheet (`?view=<id>&tab=` with `AccountBar` + `ForgetTokenDialog`, sticky horizontal tabs, Ringkasan + copy URL + Uninstall, Perbarui, Pemakaian, Domain, Backup, Kit, Admin); `/app/pasang` progressive install wizard; `/app/akun` Cloudflare accounts, token vault, and account usage (`/app/akun?id=`). Bottom navigation bar active on phones (`mobileNav` in `src/project/config.ts`).
- **Admin (`/admin`):** Operational Dashboard (4 `StatCard`s + setup checklist + quick actions), Rilis (`/admin/rilis`, status filters + `FormSheet` with dirty confirmation + 5-col mobile icon picker + `16:10` screenshot preview), Pemasangan (`/admin/pemasangan`, search + clickable summary/version filters + outdated tags + `custom_domain` + mobile card view), plus starter `Sistem` pages (Users, Settings, Backup).
- **Docs map:** [accounts-and-releases.md](./accounts-and-releases.md), [accounts-usage-vault.md](./accounts-usage-vault.md), [DEPLOY.md](./DEPLOY.md), [ui-ux/SPEC.md](./ui-ux/SPEC.md), [ui-ux/PLAN.md](./ui-ux/PLAN.md).

## Good to know

- Run `bun run check`, `bun run test` (never `bun test`), and `bun run init-project --check` after changes on this branch.
- Respect `main` vs `usecase/installer`: starter UI edits (Phase 6) must be made on `main` (`/home/fadlee/Projects/websiap-starterkit`), checked with `bun run check-branches`, then merged via `bun run sync-main`.
- Port 8787 may be occupied locally; pass `-- --port 5199` to `bun run dev`. Local dev account: `admin` / `Password123!@#`.
- `brand.test.ts` asserts `/login` has no `theme-color` meta before an icon is uploaded, so fallback `theme-color` tags in `src/project/head.tsx` are scoped to `/app` and `/admin`.
