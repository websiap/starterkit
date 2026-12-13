# PintasLink handoff

Updated 2026-12-13.

## Where the work stands

- A personal tool for the owner, not a product for others. Contract: [SPEC.md](SPEC.md). Steps: [PLAN.md](PLAN.md).
- Phases 1 to 4 are built (links, redirect, QR codes, counting, analytics), and phase 5 up to the deploy (MCP tools, README). Pushed on `usecase/pintaslink` and tagged `pintaslink/v0.1.1`. **Not deployed.** The web installer lists it through `src/project/installer.json`; `v0.1.0` is the same app without that file, so it is not listed.
- Branch made from `origin/main` at `55b7076ad`, worktree `../websiap-starterkit-pintaslink`.

## Next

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
- Local data: `.wrangler/state`, account `admin` (see `AGENTS.md`), with a few sample links. The last browser check ran on port 5180; 5173 to 5175 were in use by other worktrees.
- Domains `pintaslink.com` and `pintaslink.id` were unregistered in RDAP on 2026-12-13. A shorter one may suit better.
