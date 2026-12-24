# Installer handoff

Read with [AGENTS.md](../../AGENTS.md) and [AGENTS.project.md](../../AGENTS.project.md). Branch: `usecase/installer`.

## Where the work stands (2026-12-24)

- **Repository & branch:** `websiap-starterkit-installer` on `usecase/installer`.
- **Current goal:** a better public website for ordinary people. [SPEC](./website/SPEC.md) (draft) and a clickable [prototype](./prototypes/index.html) are written and committed **locally, not pushed**. On the user's request it now has a privacy part: a section on Beranda, the page Data Anda, and `Dikirim ke mana` per app with its admin form. The claims and their sources in the code are in SPEC §3.6; four are not confirmed. The user has not reviewed it. No app code, migration, setting or production data changed.
- **Prototype checked (2026-12-24):** no console errors and no horizontal overflow at 360 and 1280 px; the "tanpa kartu" filter and the WhatsApp settings (on, off, empty and invalid number) work, and so do all states of `Dikirim ke mana`. The app pictures are real screens with fictional data. Demos and the pages Panduan, Biaya, Tentang & Kontak, Privasi and Ketentuan do not exist yet.
- **Last code checks (2026-12-22):** `bun run check`, `bun run init-project --check`, and `bun run test` passed; not run again for this documents-only change.
- **Production (2026-12-22):** `websiap.my.id` runs `77f97720b0`: Browser Run support and the shared catalog cache.
- **Browser Run binding:** releases with a `browser` binding (Keepit) can be installed (`browserBinding` in `deploy/script.ts`). Tested against the in-memory account only, not yet with a real install.
- **Catalog cache:** `/` and `GET /api/releases` keep what they read from R2 (`catalogReads` in `releases.ts`) in the isolate and in Cloudflare's cache per data center, refreshed in the background after 5 minutes. Admin choices show at once. Installing always reads the bucket.

## Next

1. The user reviews the prototype and answers the SPEC's open questions (WhatsApp number and helper, demo account, identity for Tentang and Privasi, license, Google Fonts). Then set the SPEC to approved and write `website/PLAN.md` (skill `websiap-plan`). No app code before that.
2. Try **Hubungkan Cloudflare** once in production: it fails when the OAuth client lacks a scope (see below), and the website's step 3 depends on it.
3. Check R2 operations and CPU P99 (the Free plan allows 10 ms per request) in the Cloudflare dashboard; due around now.
4. Demos (SPEC §6) are a separate step with its own approval.
5. Next member UX validation remains **4.3** (nontechnical participant walkthrough); see [member handoff](./member-ux/HANDOFF.md), [member plan](./member-ux/PLAN.md), and [member spec](./member-ux/SPEC.md).

## What exists

- `src/features/installer/admin/Tags.tsx` (`/admin/tag`): manage tags, icons, sort order, and **Tampilkan sebagai filter** (`pinned`).
- `src/features/installer/admin/Releases.tsx` (`/admin/rilis`): assign up to 10 tags per app and queue new tags inline.
- `src/features/installer/tools.ts`: MCP tools (`installer.listInstallations`, `installer.listAdminInstallations`, `installer.listReleases`, `installer.saveRelease`, `installer.saveReleaseNotes`, `installer.removeReleaseScreenshot`, `installer.listTags`, `installer.createTag`, `installer.updateTag`, `installer.deleteTag`, `installer.listApps`, `installer.setAppTags`).
- `src/features/installer/landing/Landing.tsx` (`/`) and `app/Catalog.tsx` (`/app/pasang`): pinned filter chips, `?tag=<slug>` (and legacy `?kategori=<slug>`) filtering, clickable tag pills, and tag search.
- `docs/installer/prototypes/`: plain HTML, no build or CDN. `assets/landing.css` is a copy of the real landing stylesheet with a local font, `website.css` is what the new site adds, `site.js` draws the header, footer and WhatsApp links. Settings are kept in `localStorage` (`websiap-website-proto-v1`, `websiap-website-proto-kirim-v1`).
- Spec & plan: [tags SPEC](./tags/SPEC.md) · [tags PLAN](./tags/PLAN.md).

## Good to know

- Prototype: `python3 -m http.server 8147 --bind 127.0.0.1 -d docs/installer/prototypes`, then <http://127.0.0.1:8147/>.
- Its screenshots came from throwaway copies of the released tags (`git archive`), each with its own `.wrangler` and Vite `cacheDir`, filled through the app's API: `scripts/seed.ts` for Bimbel and Donasi, by hand for the other three. Start such dev servers one at a time, or their inspector ports clash.
- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app) on loopback with no local Worker state or real account. For Worker integration, use `bun run dev -- --port 5199` if 8787 is occupied. Never run `dev` and `preview` together.
- **OAuth scopes:** the deployed page asks for `vectorize.write` and `account-analytics.read`; both must be enabled on the Cloudflare OAuth client (not confirmed) ([DEPLOY.md](./DEPLOY.md) §3).
- Preserve uploaded branding and fallback theme-color behavior. Always run `bun run check`, `bun run test`, and `bun run init-project --check` after code changes.
