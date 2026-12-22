# Installer handoff

Read with [AGENTS.md](../../AGENTS.md) and [AGENTS.project.md](../../AGENTS.project.md). Branch: `usecase/installer`.

## Where the work stands (2026-12-22)

- **Repository & branch:** `websiap-starterkit-installer` on `usecase/installer`.
- **Current goal:** Flexible admin-managed app grouping (tags + "Tampilkan sebagai filter" / `pinned`), replacing the fixed 5-value `category` field, plus MCP support (`mcp` enabled alongside `/oauth/callback` after narrowing `MCP_PATHS` on `main`), implemented and tested.
- **Last checks (2026-12-22):** `bun run check`, `bun run init-project --check`, and `bun run test` passed.
- **Carried forward from earlier work:** Member UX through the red WebSIAP branding revision (`eda1e2096b`) is on origin; Option B (Navy) for member/auth screens is local only.
- **Production (2026-12-22):** `websiap.my.id` runs `77f97720b0`: Browser Run support and the shared catalog cache.
- **Browser Run binding (2026-12-22):** releases with a `browser` binding (Keepit) can be installed (`browserBinding` in `deploy/script.ts`). Deployed; tested against the in-memory account only, not yet with a real install of `keepit/v0.1.0`.
- **Catalog cache (2026-12-22):** the landing page and `GET /api/releases` keep what they read from R2 (`catalogReads` in `releases.ts`) in the isolate's memory and in Cloudflare's cache per data center. After 5 minutes a visit still gets the kept release (up to a day old) and the bucket is read in the background. Admin choices show at once; a new release of an app that follows the latest shows on the visit after that refresh. Installing always reads the bucket. Measured in production from one place: the landing page's first response took 4.3 s with an empty cache before the shared copy, 1.9 s right after its deploy, and 0.46 s on the first visit after a 7-minute pause (0.24 to 0.55 s when warm, about the same as `/login`). The first visit in a data center without a copy can still take 1 to 2 s.

## Next

- Around 2026-12-24, check R2 operations and CPU P99 (the Free plan allows 10 ms per request) in the Cloudflare dashboard.
- Try **Hubungkan Cloudflare** once in production: it fails when the OAuth client lacks a scope (see below).
- Optionally verify `/admin/rilis` tag assignment with a populated release in R2 and check 360px mobile layout in a browser.
- Next member UX validation remains **4.3** (nontechnical participant walkthrough); see [member handoff](./member-ux/HANDOFF.md), [member plan](./member-ux/PLAN.md), and [member spec](./member-ux/SPEC.md).

## What exists

- `src/features/installer/admin/Tags.tsx` (`/admin/tag`): manage tags, icons, sort order, and **Tampilkan sebagai filter** (`pinned`).
- `src/features/installer/admin/Releases.tsx` (`/admin/rilis`): assign up to 10 tags per app and queue new tags inline.
- `src/features/installer/tools.ts`: MCP tools (`installer.listInstallations`, `installer.listAdminInstallations`, `installer.listReleases`, `installer.saveRelease`, `installer.saveReleaseNotes`, `installer.removeReleaseScreenshot`, `installer.listTags`, `installer.createTag`, `installer.updateTag`, `installer.deleteTag`, `installer.listApps`, `installer.setAppTags`).
- `src/features/installer/landing/Landing.tsx` (`/`) and `app/Catalog.tsx` (`/app/pasang`): pinned filter chips, `?tag=<slug>` (and legacy `?kategori=<slug>`) filtering, clickable tag pills, and tag search.
- Spec & plan: [tags SPEC](./tags/SPEC.md) · [tags PLAN](./tags/PLAN.md).

## Good to know

- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app) on loopback with no local Worker state or real account. For Worker integration, use `bun run dev -- --port 5199` if 8787 is occupied. Never run `dev` and `preview` together.
- **OAuth scopes:** the deployed page asks for `vectorize.write` and `account-analytics.read`; both must be enabled on the Cloudflare OAuth client (not confirmed) ([DEPLOY.md](./DEPLOY.md) §3).
- Preserve uploaded branding and fallback theme-color behavior. Always run `bun run check`, `bun run test`, and `bun run init-project --check` after code changes.
