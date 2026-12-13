# Websiap Installer UI/UX Improvement Spec

Status: proposed design, not built (2026-12-13). Plan: [PLAN.md](./PLAN.md). Session resume: [../HANDOFF.md](../HANDOFF.md).

## 1. Goal

Close the gap between Websiap's landing-page promise ("easy, non-technical, works comfortably on a phone browser") and the actual experience across `/`, `/login` & `/signup`, `/app`, and `/admin`.

Priorities, in order:

1. **Member mobile & desktop comfort (`/app`, `/app/pasang`, `/app/akun`)** — touch ergonomics, clear affordances, lower cognitive load for non-technical Indonesian users, safe destructive actions, and mobile-friendly forms/tables.
2. **Public landing-to-install continuity (`/`, `/signup`, `/login`)** — zero sticky hover or tiny tap targets on phones, and no forced double-login when arriving from an app card.
3. **Admin operational clarity (`/admin`, `/admin/rilis`, `/admin/pemasangan`)** — actionable overview, safe release editing without accidental draft loss, and fast filtering of outdated installations on both desktop and phone.
4. **Mobile-native platform foundation (`main` starter)** — safe areas, tap feedback, 16 px touch inputs, sheet close target size, and overscroll containment that benefit every project on the starter.

## 2. Scope and Architecture Boundary

Per `AGENTS.md`, edits must respect the boundary between `usecase/installer` and `main`:

- **On `usecase/installer`** (`src/project/`, `src/features/installer/`): mobile bottom nav config, installer UI/UX flows (user, landing, admin), loading skeletons, and optional project theme alignment.
- **On `main`** (`src/renderer.tsx`, `src/ui/*`), merged back via `bun run sync-main`: viewport meta flags, mobile-native CSS baseline, button/sheet/dialog/command-palette touch polish, and `/signup?next=` continuity.

**Invariants preserved (out of scope to change):**

- Metadata-only server storage: never store plaintext Cloudflare tokens or app secrets; token sync stays browser-encrypted (`deploy/vault.ts`).
- No background polling or push notifications that would require a server-readable token.
- Never disable pinch-to-zoom (`user-scalable=no` / `maximum-scale=1`).
- Keep all existing routes and query parameters working (`?view=`, `?tab=`, `?app=`, `?worker=`, `?account=`, `/app?akun=1`, `/app/domain`, `/app/kit`, `/app/recover`).
- UI text and error messages stay in Indonesian; code, comments, and docs stay in English.

## 3. Member Area (`/app`)

### 3.1 Mobile Bottom Navigation (`mobileNav`)

The starter's `MobileNav` (`src/ui/Shell.tsx`) is already implemented and `src/features/installer/client.ts` already defines `shortLabel: 'Akun'`, yet `src/project/config.ts` does not enable `mobileNav`. Phone users currently have to reach a `28×28 px` (`size-7`) hamburger trigger in the top-left corner to switch between three pages.

- Enable `mobileNav` in `src/project/config.ts`:
  ```ts
  mobileNav: {
    primary: ['/app', '/app/pasang', '/app/akun', '/admin', '/admin/rilis', '/admin/pemasangan'],
  }
  ```
  (`mobileNavSplit` filters by active area, showing 3 tabs + *Lainnya* in `/app` and 3 tabs + *Lainnya* in `/admin`.)
- Add `shortLabel` in `src/features/installer/client.ts` for `/app` (`Aplikasi`) and `/app/pasang` (`Pasang`) so labels never truncate on 360 px viewports.

### 3.2 Launcher — "Aplikasi saya" (`app/Home.tsx`)

Current issues:
- The entire `Tile` is an `<a target="_blank">` opening the installed app, while the `↑ Update` and `Perlu setup` badges sit *inside* that link — tapping "Update" opens the live app instead of the upgrade tab.
- The only way to open management controls is a floating `32×32 px` (`size-8`) `ⓘ` ghost button overlaid on the top-right corner of the link, causing frequent mis-taps on phones.
- The grid `minmax(min(100%, 10rem), 1fr)` forces narrow 2-column (~155 px) cards on 360 px phones, truncating addresses and crowding the `ⓘ` button.
- Loading renders a bare `<Loader2 />`; empty state duplicates the header's `Pasang aplikasi` CTA.

Target design:
- **Grid:** `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` for roomy single-column cards on phones.
- **Card anatomy & affordances:**
  - Card body displays icon, title, display address (`custom_domain ?? host`), and live status dot + version (plus non-overlapping status pill).
  - Explicit bottom action bar with >= 40 px touch height:
    - Always includes **Buka** (`target="_blank"`, external icon) and **Kelola** (opens `?view=<id>`).
    - When an upgrade is available, promote **Perbarui** (`?view=<id>&tab=perbarui`) as the primary button.
    - When `probe.data?.setup === true`, promote **Selesaikan setup** (`?view=<id>&tab=admin`) so the user gets the auto-filled `SETUP_CODE` link rather than landing on the app root.
- **Loading & empty states:**
  - Replace lone `<Loader2 />` with a grid of card `Skeleton`s matching the tile shape.
  - Replace the 1-line empty text + duplicate tile with a concise onboarding card (3 short steps + single primary CTA to `/app/pasang`).
- **Heading scale:** use `text-2xl sm:text-3xl` consistently across all pages in `/app` and `/admin`.

### 3.3 App Detail Sheet (`app/Home.tsx`, `app/Tabs.tsx`, `app/Accounts.tsx`, `app/Uninstall.tsx`)

Current issues:
- 7 horizontal tabs (`Ringkasan`, `Perbarui`, `Pemakaian`, `Domain`, `Backup`, `Kit`, `Admin`) overflow a 360 px screen with no visual scroll cue, hiding the rightmost 3 tabs.
- `TabsList` sits inside the scrollable body below `AccountBar` and scrolls out of view instead of staying pinned.
- `AccountBar` places a `h-auto p-0` (~18 px tall) `Lupakan` link directly beside `Ganti token`, deleting the token immediately (including from the synced vault) with no confirmation or Undo.
- `DomainForm` (`app/Tabs.tsx`) combines prefix input and `.domain.com` suffix/select in a single `flex h-9` row, crushing the prefix field when the root domain is long on phones.

Target design:
- **Tab navigation:**
  - Pin the tab bar at the top of the sheet body (sticky) with a subtle right-edge fade mask when scrollable, and scroll the active tab into view on mount/change.
  - See Open Decision D2 on optionally merging `Backup` and `Kit` into one tab (`Cadangan & Kit`) to reduce horizontal tab pressure.
- **Token safety (`AccountBar` & `AccountsPage`):**
  - Give action buttons comfortable touch height (`min-h-9` / `size="sm"`).
  - Protect `Lupakan` / `Lupakan token` with an `AlertDialog` confirmation (explaining whether it also removes the token from synced devices) or a 5-second Undo toast before committing vault deletion.
- **Domain tab (`app/Tabs.tsx`):**
  - Stack prefix input and root-domain display/selector vertically below `sm` (`flex-col sm:flex-row`) with clear `https://<preview>` box underneath.
  - Add `autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url"` on the prefix input.
- **Backup & Admin recovery tabs:**
  - Add a **Salin link** helper where useful and present the Cloudflare secret propagation wait as a calm status callout instead of fine print.

### 3.4 Install Flow (`/app/pasang` — `app/Installer.tsx`, `app/Connect.tsx`, `app/Upgrade.tsx`)

Current issues:
- All 4 `Section` cards render expanded at once (inactive ones at `opacity-60`). Completed steps (especially the app catalog in Step 2) stay expanded, pushing Step 3/4 down the screen with no auto-scroll on stage advance.
- The global error `Alert` sits at the very top of the page — invisible on a phone when an error happens in Step 3 or Step 4.
- Visitors arriving from `/` via `/app/pasang?app=<usecase>` see no confirmation in Step 1 of which app they picked.
- Step 2 catalog lacks category filter, search, and plain-Indonesian resource notes (shows raw `"Worker 0.3 MB terkompresi · paket 6.2 MB · memakai R2 · memakai Vectorize"`).
- `Connect.tsx` gives equal visual weight to OAuth and API Token (stacked tall on mobile), lacks a short guide for Cloudflare's token screen, and uses raw `<Input type="password">` without show/hide.
- `Installer.tsx` lacks `beforeunload` protection and *"Jangan tutup halaman ini"* warning while installing (unlike `Upgrade.tsx`), lacks a progress bar for large static asset uploads (e.g., `wilayah`'s 11,151 files), and lacks a one-tap **Salin alamat** button on completion.
- Secret inputs across `Connect.tsx`, `Installer.tsx`, `Upgrade.tsx`, and `AccountsPage.tsx` use raw `<Input type="password">` instead of starter `PasswordInput`.

Target design:
- **Progressive steps:**
  - Collapse completed Step 1 and Step 2 cards into concise 1-line summaries (`Akun: <name> · [Ganti]`, `Aplikasi: <title> v<version> · [Ubah]`).
  - Smoothly scroll the newly active step into view when advancing (respecting `prefers-reduced-motion`).
  - Show an incoming-selection callout above Step 1 whenever `?app=<usecase>` is queued.
  - Place step-level errors next to the active step's submit button (and scroll any top-level error into view).
- **Connect Cloudflare (`app/Connect.tsx`):**
  - Mark *Login Cloudflare* (OAuth) with a **"Direkomendasikan · 1 klik"** badge when enabled.
  - On narrow screens (when OAuth is available and `!apiOnly`), keep *API token* behind an expandable toggle ("Atau pakai API token (untuk domain sendiri / sinkronisasi)") so first-time phone users aren't overwhelmed.
  - Add a compact 3-step micro-guide right under *"Buat token di Cloudflare"* (*1. Masuk Cloudflare → 2. Klik Continue to summary lalu Create Token → 3. Salin token & tempel di sini*).
- **Catalog in Step 2:**
  - Add category filter pills (matching `APP_CATEGORIES`) and a search box when catalog length warrants it (e.g., >= 4 apps).
  - Show friendly resource badges (`Perlu R2`, `Pakai AI / Vectorize`) with plain explanation alongside package size.
- **Inputs & Step 3:**
  - Replace all raw `<Input type="password">` with `PasswordInput` (`@/ui/PasswordInput`).
  - On `Nama Worker`, set `autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"`, display the resulting URL in a dedicated preview pill, and separate the R2/Vectorize/AI resource note into a distinct callout.
- **Step 4 (Install & Complete):**
  - Add `beforeunload` warning while `busy` during install + visible *"Jangan tutup halaman ini sampai selesai."*
  - Add a determinate progress bar inside `StepList` when an asset upload step reports `done/total`.
  - On success, add a **Salin alamat** button (clipboard copy + toast) and a clear button to return to **Aplikasi saya** alongside **Buka aplikasi / buat admin** and **Pasang domain sendiri**.

### 3.5 Accounts, Token Sync, and Resource Usage (`/app/akun` — `app/AccountsPage.tsx`, `app/Usage.tsx`)

Current issues:
- `Permissions` (`app/Accounts.tsx`) prints labels as unseparated inline text (`pasang aplikasi (R2) kit pemulihan (KV)...`), making allowed vs struck-through permissions hard to scan.
- Opening `ConnectNew` (`connecting` or `adding`) or `Ganti sandi sinkronisasi` (`changing`) provides no **Batal / Tutup** button.
- `PassphraseForm` uses raw `<Input type="password">` with no live minimum-length indicator (`MIN_PASSPHRASE = 10`) even though a forgotten passphrase cannot be recovered.
- `AccountRow` wraps up to 4 buttons arbitrarily on phones; `← Semua akun` on `/app/akun?id=...` is `h-auto p-0` (~20 px tall).
- `Usage.tsx` exposes raw Cloudflare jargon (`P99`, `GB-detik`, `Operasi kelas A/B`) with no plain-language summary, renders a bare spinner while loading, omits last-refreshed time, and renders 5-column horizontal-scroll tables on phones.

Target design:
- Render `Permissions` as compact pills with ✓ / ✕ icons.
- Add **Batal / Tutup** buttons to every inline expandable form (`ConnectNew`, `changing` passphrase).
- Switch `PassphraseForm` to `PasswordInput`, add live character count (`n/10 karakter`) and inline mismatch feedback before submit, and show a brief intro to cross-device sync on `/app/akun` when `vault.state === 'none'`.
- Give `← Semua akun` a >= 44 px touch target (`Button variant="ghost" size="sm"` or `min-h-11`).
- In `Usage.tsx`:
  - Add a 1-sentence plain-Indonesian health banner above the meters (e.g., highest quota percentage + safe/warning status) and show `%` beside each meter's fraction.
  - Replace bare `<Loader2 />` with `Skeleton` meter groups.
  - Show relative/clock timestamp next to `Muat ulang`.
  - Render per-Worker, R2 bucket, and Vectorize tables as stacked cards below `md` (`md:hidden`) and keep tables on `md+`.

## 4. Public Landing Page (`/`) & Brand Continuity

In `src/features/installer/landing/landing.css` and `src/project/head.tsx`:

- Wrap `.button:hover`, `.button-quiet:hover`, `.bar-nav a:hover`, `.bar-login:hover`, and `.chip:hover` inside `@media (hover: hover) and (pointer: fine)` to eliminate sticky hover states after taps.
- Add `-webkit-tap-highlight-color: transparent`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation`, and `user-select: none` on `.button`, `.chip`, `.bar-login`, and `.faq summary`.
- Give `.bar-login` at least `min-height: 2.75rem` (44 px) hit area.
- Improve `.chips` horizontal scrolling on phones: `scroll-snap-type: x proximity`, `scrollbar-width: none`, `-webkit-overflow-scrolling: touch`, and subtle right-edge fade hint.
- Change `.apps` grid to `repeat(auto-fill, minmax(min(100%, 17rem), 1fr))` so narrow viewports / high zoom never overflow.
- In `src/project/head.tsx`, emit light/dark `<meta name="theme-color">` tags for SPA pages too when no brand icon is uploaded yet.
- See Open Decision D1 regarding aligning SPA colors/typography with the landing page's Nusantara palette.

## 5. Admin Area (`/admin`)

### 5.1 Dashboard (`/admin` — `admin/Dashboard.tsx`)

Replace the 1-paragraph static welcome with an actionable operator overview using starter `StatCard`:

- **KPI row:** Aplikasi tampil (vs draft/belum diterbitkan), Total pemasangan aktif, Rilis tertinggal (manual apps whose bucket has a newer version), Pemasangan versi lama.
- **Health checklist:**
  - *Pendaftaran publik* status (Aktif / Ditutup, linking to `/admin/settings` — prevents forgetting to enable signup after deploy).
  - *Login Cloudflare (OAuth)* status (Terkonfigurasi / API token saja).
- **Quick actions:** links to `/admin/rilis`, `/admin/pemasangan`, `/admin/users`, and `/admin/settings`.

### 5.2 Releases (`/admin/rilis` — `admin/Releases.tsx`)

- **Migrate Editor to `FormSheet` (`@/ui/FormSheet`):** adds `dirty` tracking, unsaved-change confirmation dialog, and consistent `Batal` + `Simpan` footer.
- **Icon picker fix:** change `grid-cols-8` (overflows 360 px phones) to `grid-cols-5 sm:grid-cols-7` with >= 44 px tap targets and show the active icon's label next to the field label (`Ikon · Keluarga`).
- **Screenshot ratio:** align preview (`aspect-[16/10]`) and helper note with `landing.css`'s `16 / 10` card crop so admins see the exact crop shown to visitors.
- **List filtering & context:** add quick status filters (`Semua`, `Tampil`, `Belum diterbitkan`, `Ada versi baru`), search box, install count badge per usecase, and `Skeleton` loading cards.

### 5.3 Installations (`/admin/pemasangan` — `admin/Installations.tsx`)

- **Search & filter toolbar:** search by username, usecase, host/custom domain, or Cloudflare account; filter by usecase, version, or a one-click **"Versi lama saja"** toggle.
- **Interactive summary cards:** clicking a usecase card or version badge toggles the filter directly.
- **Display & status accuracy:** show `custom_domain` (with `workers.dev` host underneath when different) and visually tag installations older than the currently offered version.
- **Mobile layout:** render installations as compact stacked cards below `md` (`md:hidden`) and keep the sortable/filterable table on `md+`, with `Skeleton` loading state.

## 6. Starter Foundation (`main` → `bun run sync-main`)

Changes that belong on `main` because every starter-based project benefits:

| File (`main`) | Change | Why |
| --- | --- | --- |
| `src/renderer.tsx` | Add `viewport-fit=cover, interactive-widget=resizes-content` to viewport meta | Enables `env(safe-area-inset-*)` in `MobileNav` on iOS and keeps Android keyboard from covering sheet inputs |
| `src/ui/style.css` | Set `html { -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; }`, `button, a, [role="button"] { touch-action: manipulation; user-select: none; -webkit-user-select: none; }` | Removes browser tap flash, eliminates 300 ms delay, prevents long-press text selection on controls |
| `src/ui/DetailDrawer.tsx`, `FormSheet.tsx`, `drawer.tsx` | Add `overscroll-contain` on inner scroll containers | Stops scroll inside sheets/drawers from chaining into page scroll or pull-to-refresh |
| `src/ui/components/button.tsx` | Replace `transition-all` with explicit transition properties (`duration-150 ease-out`) + `active:scale-[0.97]` | Avoids expensive `all` transitions and gives instant tactile press feedback on touch |
| `src/ui/components/sheet.tsx`, `dialog.tsx` | Use `ease-[cubic-bezier(0.32,0.72,0,1)]` with open `300ms`, close `200ms`; enlarge Close `×` button hit area to >= `40×40 px` (`size-10` / `min-h-11 min-w-11`) | Snappier sheet feel (exit faster than enter) and tappable close button on phones |
| `src/ui/command/CommandPalette.tsx` | Change search `<input>` from `text-sm` to `text-base md:text-sm`; hide `↑↓ · Enter · Esc` footer on `< sm` | Prevents iOS Safari auto-zoom on focus and removes desktop-only hints on phones |
| `src/ui/auth.tsx` (+ register flow if auto-login) | Fix `/signup?next=...` continuity so new members coming from `/` do not have to re-type credentials on `/login` | Removes highest-friction mobile drop-off in the landing → install funnel |

## 7. Verification & Real-Device Testing

Every phase requires:
- `bun run check`, `bun run test`, and `bun run init-project --check` (and `bun run check-branches` for Phase 6 on `main`).
- Headless browser verification at `360×800` (mobile) and `1280×800` (desktop), in both light and dark themes.
- **Physical phone verification** (Android Chrome + iOS Safari via LAN IP) before closing the initiative: sticky hover, tap highlight, iOS input auto-zoom, notch/home-indicator safe areas, Android software keyboard resize, overscroll chaining, and thumb reachability.

## 8. Open Decisions

Confirm with the user before implementing the affected tasks:

| # | Question | Options | Default if undecided |
| --- | --- | --- | --- |
| D1 | Should `/app`, `/login`, and `/signup` align their primary color with `/` (Websiap Nusantara indigo `#1E2A5E` + `#E9A23B` via `src/project/head.tsx`) or keep the starter green (`#296c4e`)? | A) Align SPA tokens to Websiap brand palette; B) Keep starter green and use Brand logo upload only | Keep starter green until user chooses |
| D2 | In `AppSheet`, should `Backup` and `Kit` be merged into one tab (`Cadangan & Kit`) to reduce mobile horizontal tab overflow, or keep all 7 tabs with a sticky scroll cue? | A) Merge `Backup` + `Kit` (keep `?tab=kit` redirecting/scrolling inside); B) Keep 7 tabs with sticky scroll fade | Keep 7 tabs with sticky scroll fade until confirmed |
| D3 | On `main`, should `POST /api/auth/register` from `/signup` automatically create a session and redirect straight to `?next=` (matching `/setup`), or keep redirecting to `/login?next=`? | A) Auto-sign-in after `/signup` and follow `?next=`; B) Keep manual login | Auto-sign-in on `/signup` (needs `main` auth test review) |
