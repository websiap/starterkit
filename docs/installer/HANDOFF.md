# Installer handoff

Read with [AGENTS.md](../../AGENTS.md) and [AGENTS.project.md](../../AGENTS.project.md). Branch: `usecase/installer`.

## Where the work stands (2026-12-26)

- **Repository & branch:** `websiap-starterkit-installer` on `usecase/installer`. Everything is committed and pushed; nothing is half-done.
- **Current goal:** put the new app pages live: pages that show the app first, `/aplikasi` with search and filters, a short choice on `/`, and what changed per version for visitors, members, and admins ([PLAN](./website/PLAN.md) §6, [SPEC](./website/SPEC.md) §3.1, §3.2, §3.8, §3.9, §4.6). No migration.
- **Pushed, not deployed:** the 8 commits up to `e6d1a55e13` are on `origin/usecase/installer`. GitHub ran no CI for that push, because its last commit had `[skip ci]`; the commit of this handoff starts CI for the whole branch.
- **Production** still runs `5fe6897b08` (Worker version `0c0a680c`, deployed 2026-12-24) on `websiap.my.id`: the website of steps 1 to 5. Migration `installer_0008_app_pages` is applied and frozen: an older version refuses to start, so fix forward, no `wrangler rollback`; another column needs a new migration.
- **Also waiting for the deploy:** `/panduan` explains signing up at Cloudflare and the workers.dev address step by step; still without pictures.
- **Checked locally (2026-12-26), all passed:** `bun run check`, the whole test suite, `bun run init-project --check`, and the pages in a browser at 360 and 1280 px. Not tried: a real upgrade on Cloudflare with the new notes, and the dates of production's files.
- **Drafts to enter by hand:** [content/](./content/README.md): the whole Bimbel page with screenshots, and the release notes of Bimbel and VaultKit. Nothing of it is on the live site.
- **Browser Run binding:** releases with a `browser` binding (Keepit) can be installed (`browserBinding` in `deploy/script.ts`). Tested against the in-memory account only, not yet with a real install.
- **Catalog cache:** `/` and `GET /api/releases` keep what they read from R2 (`catalogReads` in `releases.ts`) in the isolate and in Cloudflare's cache per data center, refreshed in the background after 5 minutes. Admin choices show at once. Installing always reads the bucket.

## Next

First: **CI must pass** on the last commit of `usecase/installer`. Then the user downloads a backup and decides on the deploy. Deploying, tagging, and releasing each need the user's explicit approval.

Open for the user:

- Which apps are featured in `/admin/rilis` (production has none, so `/` picks in turns from the categories).
- The 6 released but hidden apps: show them or keep them hidden.
- Release notes from the starter's release script: a project writes them in `src/project/installer.json`, and `scripts/release.ts` on `main` copies them into `release.json` (website SPEC, open question 16). Not built.
- Entering the drafts at `/admin/rilis` after the deploy: who reads and enters them. Look at the dates in a history then: they are the days the files reached R2, so versions uploaded together share one.

After that:

1. Only the user can do these; empty ones keep their part off the site:
   - `/admin/settings`: **Bantuan WhatsApp** (number, hours, days chats are kept), **Tentang & Kontak** (name, city, email, story), **Privasi, Ketentuan, dan lisensi** (days backups are kept, publish both pages after a legal reading, license, address of the code).
   - `/admin/rilis`: page texts, screenshots and **Dikirim ke mana** per app. `/admin/tag`: which groups are technical.
   - Try with a test account on the real site: Google sign-in, `Hubungkan Cloudflare`, an API token, `Hapus akun saya` with a withdrawn permission (`TC-22`). Let somebody who does not know Cloudflare read Beranda (`TC-15`).
2. Try **Hubungkan Cloudflare** once in production: it fails when the OAuth client lacks a scope (see below), and the website's step 3 depends on it.
3. Check R2 operations and CPU P99 (the Free plan allows 10 ms per request) in the Cloudflare dashboard; due around now.
4. Demos (SPEC §6) are a separate step with its own approval.
5. Next member UX validation remains **4.3** (nontechnical participant walkthrough); see [member handoff](./member-ux/HANDOFF.md), [member plan](./member-ux/PLAN.md), and [member spec](./member-ux/SPEC.md).

## What exists

- `src/features/installer/admin/Tags.tsx` (`/admin/tag`): manage tags, icons, sort order, and **Tampilkan sebagai filter** (`pinned`).
- `src/features/installer/admin/Releases.tsx` (`/admin/rilis`): assign up to 10 tags per app and queue new tags inline.
- `src/features/installer/tools.ts`: MCP tools (`installer.listInstallations`, `installer.listAdminInstallations`, `installer.listReleases`, `installer.saveRelease`, `installer.saveReleaseNotes`, `installer.removeReleaseScreenshot`, `installer.listTags`, `installer.createTag`, `installer.updateTag`, `installer.deleteTag`, `installer.listApps`, `installer.setAppTags`).
- `src/features/installer/landing/`: the public website. `page.tsx` decides which pages exist, what they read, and their `<head>`; `Landing.tsx` (`/`), `Apps.tsx` (`/aplikasi`, the cards), `AppPage.tsx`, `Changes.tsx` (`/aplikasi/<app>/perubahan`), `Reading.tsx` (explanations), `Legal.tsx` (pages only the owner can publish), `ui.tsx` (header, footer, help). Tests: `website.test.ts`.
- Release notes: `changesSince` (`contract.ts`) picks what an upgrade passes; `versionDates`, `publicChanges`, and `offerDetail` (`releases.ts`) keep notes of versions not offered out of every answer; `keptNotes` caches them for 60 seconds.
- `app/Installer.tsx`: the install form; `?app=<usecase>&pasang=1` (`installPath` in `contract.ts`) opens it straight from an app's public page.
- `account.ts`, `revoke.ts`, `app/DeleteAccount.tsx` (`/app/profile?hapus=1`): a member deletes their own account (website SPEC §3.7). Tests: `account.test.ts`, which also fails when a new table keeps rows of a deleted member.
- `app/ProfilePage.tsx`: the starter's profile page with **Hapus akun** below it (`replace` in `src/project/config.ts`); not in the account menu.
- `app/Catalog.tsx` (`/app/pasang`): pinned filter chips and tag search. `/?tag=` links open the whole page.
- `docs/installer/prototypes/`: plain HTML, no build or CDN. `assets/landing.css` is a copy of the real landing stylesheet with a local font, `website.css` is what the new site adds, `site.js` draws the header, footer and WhatsApp links. Settings are kept in `localStorage` (`websiap-website-proto-v1`, `websiap-website-proto-kirim-v1`).
- Spec & plan: [tags SPEC](./tags/SPEC.md) · [tags PLAN](./tags/PLAN.md).

## Good to know

- The local data of this worktree now holds production's 33 apps and 16 tags, stub release files (they cannot be installed), and the Bimbel and VaultKit drafts.
- Prototype: `python3 -m http.server 8147 --bind 127.0.0.1 -d docs/installer/prototypes`, then <http://127.0.0.1:8147/>.
- Its screenshots came from throwaway copies of the released tags (`git archive`), each with its own `.wrangler` and Vite `cacheDir`, filled through the app's API: `scripts/seed.ts` for Bimbel and Donasi, by hand for the other three. Start such dev servers one at a time, or their inspector ports clash.
- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app) on loopback with no local Worker state or real account. For Worker integration, use `bun run dev -- --port 5199` if 8787 is occupied. Never run `dev` and `preview` together.
- **Right after a deploy or release** the public catalog may show the previous version of an app for one visit per data center: each keeps its own copy and refreshes it in the background. Installing always reads the bucket.
- **OAuth scopes:** the deployed page asks for `vectorize.write` and `account-analytics.read`; both must be enabled on the Cloudflare OAuth client (not confirmed) ([DEPLOY.md](./DEPLOY.md) §3).
- **Withdrawing a permission** (`oauth2/revoke`) was never tried with a real one. Try it in production with a test account together with `Hubungkan Cloudflare`.
- Preserve uploaded branding and fallback theme-color behavior. Always run `bun run check`, `bun run test`, and `bun run init-project --check` after code changes.
