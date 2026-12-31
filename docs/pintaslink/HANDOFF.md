# PintasLink handoff

Updated 2026-12-31.

## Where the work stands

- A personal tool for the owner, not a product for others. Contract: [SPEC.md](SPEC.md). Steps: [PLAN.md](PLAN.md).
- Phases 1 to 4 are built (links, redirect, QR codes, counting, analytics), and phase 5 up to the deploy (MCP tools, README). Released up to `pintaslink/v0.1.3` (2026-12-26 at `9f4c27aae0`). The branch now carries the newest starter (`main` `38c03d5139`).
- **Prepared for 0.1.4 (local commits, not tagged/pushed)**:
  - New migration from the starter: `mcp_0004_token_names` (adds `name` column to `mcp_grants`), so there is no way back to 0.1.3.
  - Starter updates since 0.1.3: admin password confirmation for admin-account changes and turning off that check (`Pengguna`, `Pengaturan`), rate limit on wrong current passwords when changing password, MCP install guides and named manual tokens with 7/30/90-day or 1-year (read-only) lifetimes, Claude Code and Codex shown by name, overlapping table filter/search fixes (`Link`, `QR Code`, `Pengguna`), and `otherAreaRoutes` full page reload when crossing `/app` and `/admin`.
  - Added `src/features/pintaslink/upgrade.test.ts` (rewinds to `pintaslink/v0.1.3`, checks all 14 data tables, old link redirects on GET and HEAD, HEAD not counted, QR style/payload, and stats).
  - Added `## 0.1.4` to `src/project/release-notes.md`. `src/project/installer.json` unchanged.
- Branch made from `origin/main` at `55b7076ad`, worktree `../websiap-starterkit-pintaslink`.
- Public signup stays closed for good by `src/project/settings.overrides.ts` (test: `closed-signup.test.ts`). An account sees and changes all links.
- An admin adds a person on `/admin/users`, the menu Pengguna (in the sidebar since 2026-12-26).

## Next

1. Review, push, and tag `pintaslink/v0.1.4` (and update `docs/pintaslink/PLAN.md` log once tagged).
2. The owner chooses the short domain. It is inside every QR code, so this comes before printing.
3. With the owner's OK: `bun run deploy`, add the custom domain, set **Pengaturan → Link pendek**.
4. Turn on MCP and connect Claude: only the MCP Inspector has been tried (it passed), and the starter has never been verified with the real Claude or ChatGPT.
5. Check what local workerd cannot show: city and country on a real phone, a WhatsApp preview not being counted, a scan with an Android phone and an iPhone, and the rows written in the Cloudflare dashboard.

## What exists

Everything is in `src/features/pintaslink/`:

| File | Holds |
|---|---|
| `contract.ts` | types, limits, validation, reserved codes, days and time zones |
| `links.ts` | link and tag SQL, random codes |
| `visit.ts` | what a request is worth: bot filter, device, browser, visitor hash (pure) |
| `visits.ts` | recording, rollup, cleanup, the alarm |
| `stats.ts` | reading statistics from rolled-up and raw days |
| `qr.ts` | SVG and PNG (runs in the browser) |
| `tools.ts` | MCP tools |
| `upgrade.test.ts` | upgrade check from `pintaslink/v0.1.3` to `0.1.4` |
| `app/` | pages: Home, LinkList, LinkDetail, QrPage, Analytics |

## Good to know

- `routes/public/[code].tsx` must call `next()` for anything that is not a live link. Plugin routes are registered before `/login`, `/app` and `/admin`.
- Recording a visit writes exactly 2 rows, and a test guards it. That is what the free plan's capacity rests on.
- `index.tsx` reads `publicSettings` for every page, so a redirect costs three Durable Object requests. Avoiding that needs a change on `main`; not planned.
- `src/features/mcp/admin/McpGuide.tsx` (from the starter) mentions "catatan pengguna" in the "Izin tulis" text even though `notes` is disabled in pintaslink.
- Two tests log "uncaught exception" while passing: one breaks a table on purpose, and the starter's backup tests do the same.
- Local data: `.wrangler/state`, account `admin` (see `AGENTS.md`), new in this worktree since 2026-12-26, with a member `cobaorang` and no links.
- Domains `pintaslink.com` and `pintaslink.id` were unregistered in RDAP on 2026-12-13. A shorter one may suit better.
