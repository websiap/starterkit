# Websiap Installer UI/UX Improvement Plan

Status: not started (2026-12-13). Implements [SPEC.md](./SPEC.md). Session resume: [../HANDOFF.md](../HANDOFF.md).

## Working Rules

- **Branch split:** Phases 1–5 live on `usecase/installer` (never edit files owned by `main`). Phase 6 lives on `main` (`/home/fadlee/Projects/websiap-starterkit`), verified with `bun run check-branches`, then merged into `usecase/installer` with `bun run sync-main`.
- **Checks after every phase:** `bun run check`, `bun run test` (never `bun test`), and `bun run init-project --check` on `usecase/installer`.
- **Browser check per UI phase:** verify at `360×800` (mobile) and `1280×800` (desktop), light and dark themes, using the local dev account (`admin` / `Password123!@#`) and a member account.
- **Language:** Indonesian for all UI copy and errors; English for code, comments, commit messages, and docs.
- **Session hygiene:** check off completed items here, append concise notes to the Log, and rewrite `docs/installer/HANDOFF.md` before stopping.

## Phases

### Phase 1: Quick Wins — Mobile Nav, Touch Safety, Inputs & Overflow Fixes (`usecase/installer`)

- [ ] Enable `mobileNav` in `src/project/config.ts` for `/app`, `/app/pasang`, `/app/akun`, `/admin`, `/admin/rilis`, `/admin/pemasangan`.
- [ ] Add `shortLabel` (`Aplikasi`, `Pasang`) in `src/features/installer/client.ts`.
- [ ] Replace raw `<Input type="password">` with `PasswordInput` (`@/ui/PasswordInput`) in `Connect.tsx`, `Installer.tsx`, `Upgrade.tsx`, and `AccountsPage.tsx`.
- [ ] Protect `Lupakan` (`Accounts.tsx`) and `Lupakan token` (`AccountsPage.tsx`) with a confirmation dialog (or 5 s Undo toast); enlarge touch targets on `AccountBar` actions.
- [ ] Add missing **Batal / Tutup** controls for `ConnectNew` (`connecting`, `adding`) and passphrase change (`changing`) in `AccountsPage.tsx`.
- [ ] Fix 360 px overflow bugs:
  - Stack domain prefix input and zone suffix/select vertically below `sm` in `Tabs.tsx` (`autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url"`).
  - Change icon picker grid from `grid-cols-8` to `grid-cols-5 sm:grid-cols-7` with >= 44 px targets and visible active label in `Releases.tsx`.
- [ ] Add `beforeunload` warning + *"Jangan tutup halaman ini sampai selesai."* during active install in `Installer.tsx` (matching `Upgrade.tsx`).
- [ ] Standardize page heading scale to `text-2xl sm:text-3xl` across `Home.tsx`, `Installer.tsx`, `AccountsPage.tsx`, `Releases.tsx`, and `Installations.tsx`.
- [ ] Emit light/dark `<meta name="theme-color">` fallback for SPA pages in `src/project/head.tsx`.
- [ ] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 2: Launcher (`/app`) & App Sheet UX (`usecase/installer`)

Confirm Open Decision D2 (tab consolidation vs 7 tabs) before starting.

- [ ] Redesign `Tile` in `Home.tsx`:
  - Switch grid to `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`.
  - Remove interactive badges nested inside `<a target="_blank">`; add explicit >= 40 px footer buttons (`Buka`, `Kelola`, and contextual primary `Perbarui` or `Selesaikan setup` when applicable).
- [ ] Replace `<Loader2 />` loading state with card `Skeleton`s and replace the empty state + duplicate install CTA with a clean 3-step onboarding card.
- [ ] Improve `AppSheet` in `Home.tsx`:
  - Make `TabsList` sticky above scrollable tab content with a right-edge fade scroll cue and auto-scroll active tab into view.
  - Apply D2 decision on `Backup` / `Kit` tab structure (preserve `?tab=kit` URL compatibility if merged).
- [ ] Polish `Tabs.tsx` (Backup & Admin recovery): add Copy Link action where useful and clear propagation callout box.
- [ ] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 3: Install Wizard (`/app/pasang`) & Connect Flow (`usecase/installer`)

- [ ] Convert the 4 stacked cards in `Installer.tsx` into a focused progressive flow:
  - Collapse completed Step 1 & Step 2 cards into 1-line summaries with `Ubah` buttons.
  - Auto-scroll newly active step into view on stage transitions (respect `prefers-reduced-motion`).
  - Show incoming `?app=<usecase>` banner above Step 1 before connecting Cloudflare.
  - Place/scroll error alerts near the failing step so mobile users always see them.
- [ ] Upgrade Step 2 catalog in `Installer.tsx`: add category filter chips, search input (when >= 4 apps), and plain-Indonesian resource badges (R2 / Vectorize / AI) alongside package size.
- [ ] Simplify `Connect.tsx` for mobile first-timers:
  - Highlight OAuth as **"Direkomendasikan · 1 klik"**.
  - Collapse API Token behind a disclosure toggle on narrow screens when OAuth is available and `!apiOnly`.
  - Add 3-step micro-guide beside *"Buat token di Cloudflare"*.
- [ ] Polish Step 3 & Step 4 in `Installer.tsx` / `Upgrade.tsx`:
  - Add `autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"` on Worker name, dedicated URL preview pill, and separated resource note callout.
  - Add a progress bar in `StepList` when `assets` reports `done/total`.
  - Add **Salin alamat** button (clipboard + toast) and prominent **Kembali ke Aplikasi saya** link on completion.
- [ ] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 4: Accounts, Usage (`/app/akun`) & Landing Page (`/`) Polish (`usecase/installer`)

Confirm Open Decision D1 (SPA brand color alignment) before starting.

- [ ] Upgrade `Accounts.tsx` & `AccountsPage.tsx`:
  - Render `Permissions` as compact pills with ✓ / ✕ icons.
  - Add live character counter (`n/10`) and inline mismatch validation to `PassphraseForm`; show a brief sync intro when `vault.state === 'none'`.
  - Enlarge `← Semua akun` back button hit target on `/app/akun?id=...` and replace `<Loader2 />` with `Skeleton`s.
- [ ] Upgrade `Usage.tsx`:
  - Add plain-Indonesian top status summary (highest free-allowance % + safe/warning tone) and show `%` beside each meter.
  - Replace bare `<Loader2 />` with `Skeleton` meter layout; show last-refreshed time beside `Muat ulang`.
  - Add mobile card view (`md:hidden`) for per-Worker, R2 bucket, and Vectorize tables while keeping tables on `md+`.
- [ ] Polish `landing.css` (and `Landing.tsx` if needed):
  - Gate all `:hover` rules inside `@media (hover: hover) and (pointer: fine)`.
  - Add `-webkit-tap-highlight-color: transparent`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation`, and `user-select: none` on controls (`.button`, `.chip`, `.bar-login`, `.faq summary`).
  - Give `.bar-login` >= 44 px touch height; improve `.chips` with `scroll-snap-type: x proximity`, hidden scrollbar, and right fade; update `.apps` to `minmax(min(100%, 17rem), 1fr)`.
- [ ] Apply D1 decision (optional SPA brand palette override in `src/project/head.tsx`).
- [ ] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 5: Admin UX (`/admin`, `/admin/rilis`, `/admin/pemasangan`) (`usecase/installer`)

- [ ] Build operational `Dashboard.tsx` using `StatCard` (published/draft apps, total installations, releases with newer unoffered versions, outdated installations) + configuration health checklist (public signup ON/OFF, OAuth status) + quick links.
- [ ] Upgrade `Releases.tsx`:
  - Migrate the editor drawer to `FormSheet` (`@/ui/FormSheet`) with `dirty` detection and unsaved-changes confirmation.
  - Add quick status filter bar (`Semua`, `Tampil`, `Belum diterbitkan`, `Ada versi baru`), search box, install counts per usecase, and `Skeleton` loading cards.
  - Align screenshot preview and helper text to `16/10` matching the landing page.
- [ ] Upgrade `Installations.tsx`:
  - Add search (username, usecase, host/custom domain, account) and filters (usecase, version, **"Versi lama saja"**).
  - Make summary cards and version badges clickable filter triggers.
  - Display `custom_domain` (with `host` secondary) and highlight installations behind the currently offered version.
  - Add mobile card view (`< md`) alongside desktop table (`>= md`) and `Skeleton` loader.
- [ ] Run `bun run check`, `bun run test`, `bun run init-project --check`, and mobile/desktop browser check.

### Phase 6: Starter Mobile-Native Foundation & Signup Flow (`main` → `sync-main`)

Confirm Open Decision D3 (`/signup?next=` auto-sign-in) before starting. Work in `/home/fadlee/Projects/websiap-starterkit` on `main`.

- [ ] `src/renderer.tsx`: add `viewport-fit=cover, interactive-widget=resizes-content` to viewport meta.
- [ ] `src/ui/style.css`: add mobile-native CSS baseline (`-webkit-tap-highlight-color: transparent`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation`, `user-select: none` on interactive controls).
- [ ] `src/ui/DetailDrawer.tsx`, `src/ui/FormSheet.tsx`, `src/ui/components/drawer.tsx`: add `overscroll-contain` on inner scroll bodies.
- [ ] `src/ui/components/button.tsx`: replace `transition-all` with explicit transition properties (`duration-150 ease-out`) + `active:scale-[0.97]`.
- [ ] `src/ui/components/sheet.tsx`, `src/ui/components/dialog.tsx`: switch sheet animation to `ease-[cubic-bezier(0.32,0.72,0,1)]` (`duration-300` open / `duration-200` close) and enlarge Close `×` hit area to >= `40×40 px`.
- [ ] `src/ui/command/CommandPalette.tsx`: set search input to `text-base md:text-sm` and hide keyboard shortcut footer on `< sm`.
- [ ] `src/ui/auth.tsx` (and auth register handler if D3 = auto-sign-in): fix `/signup?next=...` continuity + update auth tests.
- [ ] Run `bun run check`, `bun run test`, and `bun run check-branches` on `main`; push `main`; run `bun run sync-main` on `usecase/installer`.

### Phase 7: End-to-End & Real-Device Mobile Verification

- [ ] Full Playwright/headless sweep across `/`, `/login`, `/signup`, `/app`, `/app/pasang`, `/app/akun`, `/admin`, `/admin/rilis`, `/admin/pemasangan` at `360×800` and `1280×800`, light and dark themes.
- [ ] Physical phone test (Android Chrome + iOS Safari on LAN IP):
  - No gray/blue tap flash; no sticky hover on landing buttons or chips.
  - No iOS Safari zoom when focusing inputs (including CommandPalette and domain input).
  - Bottom nav clears home indicator / gesture bar; Android keyboard does not cover sheet inputs.
  - Scrolling inside App Sheet / Release FormSheet does not trigger pull-to-refresh or scroll the page behind.
  - All critical flows (tile actions, install wizard, vault passphrase, admin release edit) comfortable one-handed.

## Log

- 2026-12-13: Audited full codebase (`landing/`, `app/`, `admin/`, `src/project/`, `src/ui/`, `src/renderer.tsx`) against desktop/mobile usability, Emil Kowalski's design engineering principles, and mobile-native platform rules. Wrote `SPEC.md` and `PLAN.md`; updated `docs/installer/HANDOFF.md`. Ready for user review of open decisions (D1–D3) and Phase 1 execution.
