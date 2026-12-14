# Installer handoff

Read with `AGENTS.md` and `AGENTS.project.md`. Updated 2026-12-14.

## Where the work stands

- **Usage stats fix (`usecase/installer`):** excluded per-request `workerCpuP99Ms` from `FREE_ALLOWANCE` and `UsageSummary` (`contract.ts`, `app/Usage.tsx`) so 1%-slowest CPU bursts no longer inflate Free-plan quota alerts; CPU P99 now renders as an informational latency metric (`Waktu CPU (P99, 1% terlambat)`).
- **UI/UX improvements — Phases 1–6 done (`main` merged in PR #18 `55b7076ad` & synced into `usecase/installer`):** see [ui-ux/SPEC.md](./ui-ux/SPEC.md) and [ui-ux/PLAN.md](./ui-ux/PLAN.md) for every task and commit log.
  - **`usecase/installer` (Phases 1–5):** `mobileNav` bottom bar for `/app` & `/admin`, `PasswordInput` everywhere, `ForgetTokenDialog` confirmation, 360 px overflow fixes, redesigned `/app` tiles & sticky sheet tabs, progressive `/app/pasang` wizard with catalog filters/progress bar/copy URL, `/app/akun` & `Usage` mobile cards + plain-Indonesian quota summary, `landing.css` capability-gated hovers & touch fixes, and upgraded `/admin` (KPI dashboard + setup checklist, `FormSheet` releases editor, filterable mobile-ready installations).
  - **`main` (PR #18, merged at `55b7076ad`, synced via `bun run sync-main`):** `viewport-fit=cover, interactive-widget=resizes-content` in `src/renderer.tsx`, mobile-native CSS baseline in `src/ui/style.css`, `overscroll-contain` + safe-area padding in drawers/sheets, `Button` press feedback & explicit transitions, snappier `Sheet`/`Dialog` timing + 44 px / 40 px close hit targets, 16 px `CommandPalette` input, and `/signup?next=...` + query-preserving `?next=` redirect continuity in `src/ui/auth.tsx`, `src/index.tsx`, and `src/ui/Shell.tsx`.
  - Verified: PR #18 passed 32/32 CI checks (including all 30 `usecase/*` branches); `usecase/installer` passes `bun run init-project --check`, `bun run check`, `bun run test` (60/60 files, 578 passed), and Playwright Chromium sweep (`360×800` & `1280×800`, light & dark, 0 errors, 0 horizontal overflow).
- **Previously pushed code (not yet deployed):**
  - Catalog card package size (`Offer.packageBytes` in `releases.ts`, `releaseSize` in `contract.ts`).
  - Accounts page (`/app/akun`), browser-encrypted token vault, and GraphQL resource usage (`Pemakaian` tab and `/app/akun?id=`): see [accounts-usage-vault.md](./accounts-usage-vault.md).
  - Rate Limiting bindings, `client/_headers` & `client/_redirects` asset rules, large asset manifests (>512 KB via `/api/relay/upload`), and Workers AI / Vectorize index support.

## What is next

1. **Push `usecase/installer` (when ready):**
   - Note that GitHub Actions (`check-branches.yml`) may also push an automated merge of `55b7076ad` to `origin/usecase/installer` after PR #18's merge — pull/merge if `git push` sees it.
2. **UI/UX Phase 7 (populated-data & physical phone verification):**
   - Verify populated AppSheet, Domain stacked form, Usage mobile cards, Releases `FormSheet` icon picker, and Installations filters with real/seeded releases and installations.
   - Test on physical Android Chrome and iOS Safari over LAN IP (`bun run dev -- --host --port 5199`) for sticky hover, tap highlight, iOS 16 px input zoom, notch/home-indicator safe areas, Android keyboard resize, and overscroll containment.
   - Optional open decisions still deferred to user preference: `D1` (align SPA palette to `/` indigo/turmeric via `src/project/head.tsx`) and `D2` (keep 7 sticky tabs vs merge Backup + Kit in `AppSheet`).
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
- Port 8787 may be occupied locally; pass `-- --port 5199` to `bun run dev`. Local dev account: `admin` / `Password123!@#`.
- `brand.test.ts` asserts `/login` has no `theme-color` meta before an icon is uploaded, so fallback `theme-color` tags in `src/project/head.tsx` are scoped to `/app` and `/admin`.
