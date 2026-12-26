# PintasLink handoff

Updated 2026-12-26.

## Where the work stands

- A personal tool for the owner, not a product for others. Contract: [SPEC.md](SPEC.md). Steps: [PLAN.md](PLAN.md).
- Phases 1 to 4 are built (links, redirect, QR codes, counting, analytics), and phase 5 up to the deploy (MCP tools, README). Pushed on `usecase/pintaslink` and released up to `pintaslink/v0.1.2`. **Not deployed.** The web installer lists it through `src/project/installer.json`; `v0.1.0` is the same app without that file, so it is not listed.
- Branch made from `origin/main` at `55b7076ad`, worktree `../websiap-starterkit-pintaslink`.
- **Done, committed, not pushed, not released**: Public signup is closed for good by `src/project/settings.overrides.ts` (test: `closed-signup.test.ts`). An account sees and changes all links. The notes of 0.1.3 are in `src/project/release-notes.md`; that version also carries the starter's changes since v0.1.2, with new migrations, so there is no way back to v0.1.2.
- An admin can still add a person on `/admin/users`. That page works but is not in the menu (`nav.hide` in `src/project/config.ts`), so the release notes give its address. Waiting for the user: keep it so, or remove that line to show the menu.
- Checks: `bun run check`, all tests, and `bun run init-project --check` pass (2026-12-26).

## Next

0. Push, and release `pintaslink/v0.1.3` when the user asks (skill `websiap-release`).
1. The owner chooses the short domain. It is inside every QR code, so this comes before printing.
2. With the owner's OK: `bun run deploy`, add the custom domain, set **Pengaturan → Link pendek**.
3. Turn on MCP and connect Claude: only the MCP Inspector has been tried (it passed), and the starter has never been verified with the real Claude or ChatGPT.
4. Check what local workerd cannot show: city and country on a real phone, a WhatsApp preview not being counted, a scan with an Android phone and an iPhone, and the rows written in the Cloudflare dashboard.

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
| `app/` | pages: Home, LinkList, LinkDetail, QrPage, Analytics |

## Good to know

- `routes/public/[code].tsx` must call `next()` for anything that is not a live link. Plugin routes are registered before `/login`, `/app` and `/admin`.
- Recording a visit writes exactly 2 rows, and a test guards it. That is what the free plan's capacity rests on.
- `index.tsx` reads `publicSettings` for every page, so a redirect costs three Durable Object requests. Avoiding that needs a change on `main`; not planned.
- Two tests log "uncaught exception" while passing: one breaks a table on purpose, and the starter's backup tests do the same.
- Local data: `.wrangler/state`, account `admin` (see `AGENTS.md`), new in this worktree since 2026-12-26, with a member `cobaorang` and no links.
- Domains `pintaslink.com` and `pintaslink.id` were unregistered in RDAP on 2026-12-13. A shorter one may suit better.
