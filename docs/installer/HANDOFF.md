# Installer handoff

Read with [AGENTS.md](../../AGENTS.md) and [AGENTS.project.md](../../AGENTS.project.md). Branch: `usecase/installer`.

## Where the work stands (2026-12-26)

- **Repository & branch:** `websiap-starterkit-installer` on `usecase/installer`. `git log origin/usecase/installer..` lists what is not pushed: the page drafts of BukuWarga, Donasi, Shopkit, PintasLink, and Acara, one commit each.
- **Current goal:** fill the app pages on the live site ([PLAN](./website/PLAN.md) §6, [SPEC](./website/SPEC.md) §3.2, §3.9).
- **Production** runs `f67d49df93`, deployed by the user on 2026-12-26. The user entered both drafts there the same day with `scripts/enter-draft.ts`: Bimbel's page with 7 pictures and its notes, and VaultKit's release notes. **VaultKit's page texts and pictures are not entered yet**: they were written after that. Migration `installer_0008_app_pages` is applied and frozen: an older version refuses to start, so fix forward, no `wrangler rollback`; another column needs a new migration.
- **Pushed, nothing to deploy:** the whole draft of VaultKit's page ([content/vaultkit.md](./content/vaultkit.md)), a one-line summary for the 26 other apps (`content/<app>.md`), and `scripts/enter-draft.ts` for several apps in one run. The script reads the drafts from this folder.
- **Whole drafts from before:** resto (0.3.1), school-payment, lms, silsilah (0.2.1), sebarayat (0.1.4), mizwala, absensi (0.4.0). SebarAyat's texts, notes, and `2-gambar-hp` for 0.1.4 are to be entered again (delete the old picture with the caption "Buat dan bagikan langsung dari HP" at `/admin/rilis` first: the script takes a picture with the same caption and kind as already entered).
- **Whole drafts, wave 2, not entered on the live site:** bukuwarga (0.1.0), donations (0.2.2), shopkit (0.1.0), pintaslink (0.1.2), event (0.3.1). Each has its texts, *Dikirim ke mana* with evidence, screenshots with invented data, and notes for every tag. What does not work in an app is written in its draft and was reported, not fixed.
- **Only a summary so far:** the 19 other apps (`grep -l "Only the summary so far" docs/installer/content/*.md`).
- **Checked locally (2026-12-26):** `bun run check` and the whole test suite passed (972 passed, 8 skipped), and `bun run init-project --check`. Not tried: a real upgrade on Cloudflare with the new notes.
- **Browser Run binding:** releases with a `browser` binding (Keepit) can be installed (`browserBinding` in `deploy/script.ts`). Tested against the in-memory account only, not yet with a real install.
- **Notes from the release:** the installer shows `notes` of `release.json` where an admin wrote none (website SPEC §4.6; `package-notes.test.ts`). The starter's half (`scripts/release.ts` reads `src/project/release-notes.md`) is merged here. No built package with notes was tried yet. Not deployed: the live site ignores the field until then, and `scripts/enter-draft.ts` works with both.
- **Catalog cache:** `/` and `GET /api/releases` keep what they read from R2 (`catalogReads` in `releases.ts`) in the isolate and in Cloudflare's cache per data center, refreshed in the background after 5 minutes. Admin choices show at once. Installing always reads the bucket.

## Next

First, by the user, after reading [content/vaultkit.md](./content/vaultkit.md): `bun scripts/enter-draft.ts vaultkit --url https://websiap.my.id`. It lists the changes before saving; the notes are there already, so only texts and pictures should be listed. The summaries of all apps can go in the same run: `bun scripts/enter-draft.ts --semua --url https://websiap.my.id`. Then look at the page, and at the dates in both histories: they are the days the files reached R2, so versions uploaded together share one.

Then the five drafts of wave 2, after reading them: `bun scripts/enter-draft.ts bukuwarga donations shopkit pintaslink event --url https://websiap.my.id`.

The next work for an agent, when the user asks: a whole draft for the 19 other apps, one at a time, as [content/README.md](./content/README.md) describes.

Pushing, deploying, tagging, and releasing each need the user's explicit approval.

Open for the user:

- SebarAyat: try a video on an iPhone and an Android phone ([content/sebarayat.md](./content/sebarayat.md), "What does not work yet").
- Which apps are featured in `/admin/rilis` (production has none, so `/` picks in turns from the categories).
- The 6 released but hidden apps: show them or keep them hidden.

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
- `scripts/enter-draft.ts`: enters a draft through the admin API; `scripts/lib/app-draft.ts` reads, checks, and compares (`draft.test.ts`).
- `app/Installer.tsx`: the install form; `?app=<usecase>&pasang=1` (`installPath` in `contract.ts`) opens it straight from an app's public page.
- `account.ts`, `revoke.ts`, `app/DeleteAccount.tsx` (`/app/profile?hapus=1`): a member deletes their own account (website SPEC §3.7). Tests: `account.test.ts`, which also fails when a new table keeps rows of a deleted member.
- `app/ProfilePage.tsx`: the starter's profile page with **Hapus akun** below it (`replace` in `src/project/config.ts`); not in the account menu.
- `app/Catalog.tsx` (`/app/pasang`): pinned filter chips and tag search. `/?tag=` links open the whole page.
- `docs/installer/prototypes/`: plain HTML, no build or CDN. `assets/landing.css` is a copy of the real landing stylesheet with a local font, `website.css` is what the new site adds, `site.js` draws the header, footer and WhatsApp links. Settings are kept in `localStorage` (`websiap-website-proto-v1`, `websiap-website-proto-kirim-v1`).
- Spec & plan: [tags SPEC](./tags/SPEC.md) · [tags PLAN](./tags/PLAN.md).

## Good to know

- The local data of this worktree now holds production's 33 apps and 16 tags, stub release files (they cannot be installed), and the Bimbel and VaultKit drafts.
- Screenshots for a draft: `contoh.mjs` and `<app>/contoh-isi.mjs` in `content/` fill a throwaway copy of the tag with invented data. An app's own seed may name real banks or places (Acara's does): read it first. Run one heavy process at a time; the computer has crashed from overload.
- Prototype: `python3 -m http.server 8147 --bind 127.0.0.1 -d docs/installer/prototypes`, then <http://127.0.0.1:8147/>.
- Its screenshots came from throwaway copies of the released tags (`git archive`), each with its own `.wrangler` and Vite `cacheDir`, filled through the app's API: `scripts/seed.ts` for Bimbel and Donasi, by hand for the other three. Start such dev servers one at a time, or their inspector ports clash.
- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app) on loopback with no local Worker state or real account. For Worker integration, use `bun run dev -- --port 5199` if 8787 is occupied. Never run `dev` and `preview` together.
- **Right after a deploy or release** the public catalog may show the previous version of an app for one visit per data center: each keeps its own copy and refreshes it in the background. Installing always reads the bucket.
- **OAuth scopes:** the deployed page asks for `vectorize.write` and `account-analytics.read`; both must be enabled on the Cloudflare OAuth client (not confirmed) ([DEPLOY.md](./DEPLOY.md) §3).
- **Withdrawing a permission** (`oauth2/revoke`) was never tried with a real one. Try it in production with a test account together with `Hubungkan Cloudflare`.
- Preserve uploaded branding and fallback theme-color behavior. Always run `bun run check`, `bun run test`, and `bun run init-project --check` after code changes.
