# Websiap Installer UI/UX Improvement Plan

Status: Phases 1–6 done (2026-12-13, local commits on `main` and `usecase/installer`, not yet pushed); Phase 7 (populated-data & physical phone verification) next. Implements [SPEC.md](./SPEC.md). Session resume: [../HANDOFF.md](../HANDOFF.md).

## Working Rules

- **Branch split:** Phases 1–5 live on `usecase/installer` (never edit files owned by `main`). Phase 6 lives on `main` (`/home/fadlee/Projects/websiap-starterkit`), verified with `bun run check-branches`, then merged into `usecase/installer` with `bun run sync-main`.
- **Checks after every phase:** `bun run check`, `bun run test` (never `bun test`), and `bun run init-project --check` on `usecase/installer`.
- **Browser check per UI phase:** verify at `360×800` (mobile) and `1280×800` (desktop), light and dark themes, using the local dev account (`admin` / `Password123!@#`) and a member account.
- **Language:** Indonesian for all UI copy and errors; English for code, comments, commit messages, and docs.
- **Session hygiene:** check off completed items here, append concise notes to the Log, and rewrite `docs/installer/HANDOFF.md` before stopping.

## Phases

### Phase 1: Quick Wins — Mobile Nav, Touch Safety, Inputs & Overflow Fixes (`usecase/installer`)

- [x] Enable `mobileNav` in `src/project/config.ts` for `/app`, `/app/pasang`, `/app/akun`, `/admin`, `/admin/rilis`, `/admin/pemasangan`.
- [x] Add `shortLabel` (`Aplikasi`, `Pasang`) in `src/features/installer/client.ts`.
- [x] Replace raw `<Input type="password">` with `PasswordInput` (`@/ui/PasswordInput`) in `Connect.tsx`, `Installer.tsx`, `Upgrade.tsx`, and `AccountsPage.tsx`.
- [x] Protect `Lupakan` (`Accounts.tsx`) and `Lupakan token` (`AccountsPage.tsx`) with a confirmation dialog (`ForgetTokenDialog`); enlarge touch targets on `AccountBar` actions.
- [x] Add missing **Batal / Tutup** controls for `ConnectNew` (`connecting`, `adding`) and passphrase change (`changing`) in `AccountsPage.tsx`.
- [x] Fix 360 px overflow bugs:
  - Stack domain prefix input and zone suffix/select vertically below `sm` in `Tabs.tsx` (`autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url"`).
  - Change icon picker grid from `grid-cols-8` to `grid-cols-5 sm:grid-cols-7` with >= 44 px targets and visible active label in `Releases.tsx`.
- [x] Add `beforeunload` warning + *"Jangan tutup halaman ini sampai selesai."* during active install in `Installer.tsx` (matching `Upgrade.tsx`).
- [x] Standardize page heading scale to `text-2xl sm:text-3xl` across `Home.tsx`, `Installer.tsx`, `AccountsPage.tsx`, `Releases.tsx`, and `Installations.tsx`.
- [x] Emit light/dark `<meta name="theme-color">` fallback for `/app` and `/admin` in `src/project/head.tsx` (scoped away from `/login` so `brand.test.ts` stays untouched).
- [x] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 2: Launcher (`/app`) & App Sheet UX (`usecase/installer`)

Used SPEC default for D2 (keep 7 tabs with sticky scroll fade; revisit if user prefers merging Backup + Kit).

- [x] Redesign `Tile` in `Home.tsx`:
  - Switch grid to `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`.
  - Remove interactive badges nested inside `<a target="_blank">`; add explicit >= 40 px footer buttons (`Buka`, `Kelola`, and contextual primary `Perbarui` or `Selesaikan setup` when applicable).
- [x] Replace `<Loader2 />` loading state with card `Skeleton`s and replace the empty state + duplicate install CTA with a clean 3-step onboarding card.
- [x] Improve `AppSheet` in `Home.tsx`:
  - Make `TabsList` sticky above scrollable tab content with edge fade scroll cues (`StickyTabsBar`) and auto-scroll active tab into view.
  - Add inline `CopyButton` for the app URL in `Summary`.
- [x] Polish `Tabs.tsx` (Backup & Admin recovery): add `CopyButton` for generated links, calm `Alert` propagation callout box, and text-labelled loading states.
- [x] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 3: Install Wizard (`/app/pasang`) & Connect Flow (`usecase/installer`)

- [x] Convert the 4 stacked cards in `Installer.tsx` into a focused progressive flow:
  - Collapse completed Step 1 & Step 2 cards into 1-line summaries with `Ganti akun` / `Ubah` buttons.
  - Auto-scroll newly active step into view on stage transitions (respect `prefers-reduced-motion`).
  - Show incoming `?app=<usecase>` banner above Step 1 before connecting Cloudflare.
  - Place error alerts inside the active step so mobile users always see them.
- [x] Upgrade Step 2 catalog in `Installer.tsx`: add category filter chips, search input (when >= 4 apps), `Skeleton` cards, and plain-Indonesian resource badges (`Perlu R2`, `Pakai AI · Vectorize`) alongside package size.
- [x] Simplify `Connect.tsx` for mobile first-timers:
  - Highlight OAuth as **"Direkomendasikan · 1 klik"**.
  - Collapse API Token behind a disclosure button on narrow screens when OAuth is available and `!apiOnly`.
  - Add 3-step micro-guide beside *"Buat token di Cloudflare"*.
- [x] Polish Step 3 & Step 4 in `Installer.tsx` / `Upgrade.tsx`:
  - Add `autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"` on Worker name, dedicated URL preview pill, and separated resource note callout.
  - Add a determinate progress bar in `StepList` when `assets` reports `done/total berkas`.
  - Add **Salin alamat** button (`CopyButton`) and **Kembali ke Aplikasi saya** link on completion.
- [x] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 4: Accounts, Usage (`/app/akun`) & Landing Page (`/`) Polish (`usecase/installer`)

Used SPEC default for D1 (keep starter green in SPA until user opts in to Nusantara palette override).

- [x] Upgrade `Accounts.tsx` & `AccountsPage.tsx`:
  - Render `Permissions` as compact pills with ✓ / ✕ icons.
  - Add live character counter (`n/10 karakter`) and inline mismatch validation to `PassphraseForm`; show a brief sync intro when `vault.state === 'none'`.
  - Enlarge `← Semua akun` back button hit target (`min-h-11`) on `/app/akun?id=...` and replace `<Loader2 />` with `Skeleton`s.
- [x] Upgrade `Usage.tsx`:
  - Add plain-Indonesian top status summary (`UsageSummary`) and show `(%)` beside each meter.
  - Replace bare `<Loader2 />` with `Skeleton` meter layout; show `Dimuat pukul HH.MM` beside `Muat ulang`.
  - Add mobile card view (`md:hidden`) for per-Worker, R2 bucket, and Vectorize tables while keeping tables on `md+`.
- [x] Polish `landing.css`:
  - Gate all `:hover` rules inside `@media (hover: hover) and (pointer: fine)`.
  - Add `-webkit-tap-highlight-color: transparent`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation`, and `user-select: none` on controls (`.button`, `.chip`, `.bar-login`, `.faq summary`).
  - Give `.bar-login` >= 44 px touch height; improve `.chips` with `scroll-snap-type: x proximity`, hidden scrollbar, and mobile right fade; update `.apps` to `minmax(min(100%, 17rem), 1fr)`.
- [ ] (Optional, gated on D1) Align SPA brand palette via `src/project/head.tsx` if user chooses option A.
- [x] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 5: Admin UX (`/admin`, `/admin/rilis`, `/admin/pemasangan`) (`usecase/installer`)

- [x] Build operational `Dashboard.tsx` using `StatCard` (published/draft apps, total installations, releases with newer unoffered versions, outdated installations) + configuration health checklist (public signup ON/OFF, OAuth status) + quick links.
- [x] Upgrade `Releases.tsx`:
  - Migrate the editor drawer to `FormSheet` (`@/ui/FormSheet`) with `dirty` detection and unsaved-changes confirmation.
  - Add quick status filter bar (`Semua`, `Tampil`, `Belum diterbitkan`, `Ada versi baru`), search box, install counts per usecase, and `Skeleton` loading cards.
  - Align screenshot preview (`aspect-[16/10]`) and helper text to `16:10` matching the landing page.
- [x] Upgrade `Installations.tsx`:
  - Add search (username, usecase, host/custom domain, account) and filters (usecase, version, **"Versi lama saja"**).
  - Make summary cards and version badges clickable filter triggers.
  - Display `custom_domain` (with `host` secondary) and highlight installations behind the currently offered version.
  - Add mobile card view (`< md`) alongside desktop table (`>= md`) and `Skeleton` loader.
- [x] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 6: Starter Mobile-Native Foundation & Signup Flow (`main` → `sync-main`)

Done on `main` (`551c6e878`) and merged into `usecase/installer` via `bun run sync-main main`. Note: `POST /api/auth/register` already created a session and set the cookie; the bug was `src/ui/auth.tsx` routing `/signup` to `/login?next=...` while `src/index.tsx` ignored `?next=` for signed-in users.

- [x] `src/renderer.tsx`: add `viewport-fit=cover, interactive-widget=resizes-content` to viewport meta.
- [x] `src/ui/style.css`: add mobile-native CSS baseline (`-webkit-tap-highlight-color: transparent`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation` on `button, a, [role="button"]`, `user-select: none` on `button, [role="button"]`).
- [x] `src/ui/DetailDrawer.tsx`, `src/ui/FormSheet.tsx`, `src/ui/Shell.tsx` (`MobileNav` drawer), `src/ui/command/CommandPalette.tsx`: add `overscroll-contain` on inner scroll bodies and `env(safe-area-inset-bottom)` padding on drawer/sheet bodies/footers.
- [x] `src/ui/components/button.tsx`: replace `transition-all` with explicit transition properties (`duration-150 ease-out`) + `active:scale-[0.97]`.
- [x] `src/ui/components/sheet.tsx`, `src/ui/components/dialog.tsx`: switch sheet animation to `ease-[cubic-bezier(0.32,0.72,0,1)]` (`duration-300` open / `duration-200` close) and enlarge Close `×` hit area (`size-11` on Sheet, `size-10` on Dialog; `pr-14` on `DetailDrawer` / `FormSheet` headers).
- [x] `src/ui/command/CommandPalette.tsx`: set search input to `text-base md:text-sm` and hide keyboard shortcut footer on `< sm`.
- [x] `src/ui/auth.tsx`, `src/index.tsx`, `src/ui/Shell.tsx`, `tests/areas.test.ts`: route `/signup` directly to `nextPath('/login')`, honor safe non-auth `?next=` on `/:screen` for signed-in users, and preserve query strings when redirecting anonymous `/app/*` and `/admin/*` visitors to `/login?next=...`.
- [x] Run `bun run check` & `bun run test` on `main` (63/63 files, 611 passed) and `bun run sync-main main` on `usecase/installer` (clean merge, `init-project --check --base main` OK, 60/60 files, 578 passed). Push `main` (triggering CI `check-branches`) and `usecase/installer` when ready.

### Phase 7: End-to-End & Real-Device Mobile Verification

- [x] Headless Playwright sweep across `/`, `/app`, `/app/pasang`, `/app/akun`, `/admin`, `/admin/rilis`, `/admin/pemasangan` at `360×800` and `1280×800`, light and dark themes (zero JS errors, zero horizontal overflow).
- [ ] Re-verify with populated catalog releases and active installations (AppSheet sticky tabs, Domain stacked form, Usage mobile cards, Releases `FormSheet` icon picker, Installations filters/mobile cards).
- [ ] Physical phone test (Android Chrome + iOS Safari on LAN IP) after Phase 6:
  - No gray/blue tap flash; no sticky hover on landing buttons or chips.
  - No iOS Safari zoom when focusing inputs (including CommandPalette and domain input).
  - Bottom nav clears home indicator / gesture bar; Android keyboard does not cover sheet inputs.
  - Scrolling inside App Sheet / Release FormSheet does not trigger pull-to-refresh or scroll the page behind.
  - All critical flows (tile actions, install wizard, vault passphrase, admin release edit) comfortable one-handed.

## Log

- 2026-12-13: Audited full codebase (`landing/`, `app/`, `admin/`, `src/project/`, `src/ui/`, `src/renderer.tsx`) and wrote `SPEC.md`, `PLAN.md`, and `HANDOFF.md` (`2b4e60e63`).
- 2026-12-13 (Phase 1, `8cb3c51e3`): Enabled `mobileNav` (`config.ts`) and `shortLabel`s (`client.ts`), migrated password inputs to `PasswordInput`, added `ForgetTokenDialog` confirmation and missing `Batal` buttons, fixed 360 px overflow on Domain input (`Tabs.tsx`) and icon picker (`Releases.tsx`), added install `beforeunload`, standardized page headings, and scoped SPA `theme-color` fallback in `src/project/head.tsx` to `/app` & `/admin` (keeping `brand.test.ts` on `/login` green). 60/60 test files (577 passed), `init-project --check` OK.
- 2026-12-13 (Phase 2, `dd2d7eb50`): Redesigned `Tile` (`Home.tsx`) with 1-col mobile grid and explicit action buttons (no interactive badges inside `<a>`), added `Skeleton` loading and 3-step onboarding empty card, added sticky horizontal `TabsList` with fade hints (`StickyTabsBar`), added shared `CopyButton` (`Connect.tsx`) used in `Summary` and `Tabs.tsx` (Backup/Recovery links + propagation callout). 60/60 test files passed.
- 2026-12-13 (Phase 3, `4dcb6e7ac`): Made `/app/pasang` progressive (collapsed completed steps with summaries, auto-scroll on stage advance, `?app=` incoming banner, step-scoped errors), added catalog category chips/search/resource badges, added OAuth recommended badge + mobile API-token disclosure + 3-step guide in `Connect.tsx`, added upload progress bar in `StepList` (`Upgrade.tsx`), added Worker URL preview + Copy URL + back-to-app actions on completion. 60/60 test files passed.
- 2026-12-13 (Phase 4, `ffbb72ac0`): Added ✓/✕ permission pills (`Accounts.tsx`), live passphrase counter + sync intro + `min-h-11` back button + `Skeleton` (`AccountsPage.tsx`), plain-Indonesian `UsageSummary` + `%` meters + timestamp + `Skeleton` + mobile breakdown cards (`Usage.tsx`), and mobile-native touch/hover fixes in `landing.css`. 60/60 test files passed.
- 2026-12-13 (Phase 5, `f56e85aab`): Replaced static `/admin` welcome with 4 `StatCard` KPIs, setup health checklist, and quick actions (`Dashboard.tsx`); migrated `Releases.tsx` editor to `FormSheet` with `dirty` confirmation, filters, install counts, and `16:10` screenshot ratio; added search, clickable summary/version filters, outdated badges, `custom_domain`, and mobile cards in `Installations.tsx`. 60/60 test files passed.
- 2026-12-13 (Browser check, Playwright Chromium on port 5199, `360×800` + `1280×800`, light + dark): Caught and fixed 3 issues — (1) mobile API-token disclosure button in `Connect.tsx` had `whitespace-nowrap` causing 450 px overflow on 360 px screen (`whitespace-normal h-auto py-2.5` fixed it to 360 px), (2) `VaultPanel` guard in `AccountsPage.tsx` hid the `vault.state === 'none'` sync intro when `top={false}`, (3) `StatCard` hints on `Dashboard.tsx` said "Semua tampil" when 0 releases existed. Re-ran sweep: 0 console/page errors, 0 horizontal overflow on all pages, bottom nav + PasswordInput toggle + Cancel button + theme-color metas verified.
- 2026-12-13 (Phase 6 on `main` `551c6e878`, synced to `usecase/installer` via `bun run sync-main main`): Added `viewport-fit=cover, interactive-widget=resizes-content` in `src/renderer.tsx`, mobile-native touch/selection baseline in `src/ui/style.css`, `overscroll-contain` + bottom safe-area padding in `DetailDrawer`, `FormSheet`, `MobileNav` drawer, and `CommandPalette`, press feedback & specific transitions in `Button`, snappier easing + `44px`/`40px` close targets in `Sheet`/`Dialog`, 16 px mobile input + hidden desktop hints in `CommandPalette`, and fixed `/signup?next=...` + query-preserving `?next=` redirects in `src/ui/auth.tsx`, `src/index.tsx`, and `src/ui/Shell.tsx` with tests in `tests/areas.test.ts`. `main`: 63/63 test files (611 passed); `usecase/installer` after `sync-main main`: clean merge, `init-project --check --base main` OK, 60/60 test files (578 passed).
