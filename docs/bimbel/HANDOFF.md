# Handoff: bimbel

## Where the work stands (2026-11-25)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`, made from `main` at `0b87207`. Everything is committed; **nothing is pushed**. `origin/main` was merged on 2026-11-25 (phone `mobileNav`).
- The user's goal (2026-11-24): finish every PLAN phase, committed in steps. **PLAN phases 0 to 9 are done** (see the log in [PLAN.md](PLAN.md)). `bun run check`, `bun run test` (all green) and `bun run build` pass; `init-project --check` passes.
- Not done, by design: the release tag `bimbel/v0.1.0` and any deployment. Both need the user's explicit request (AGENTS.md, "Releasing a project branch").
- Naming: the project is called **bimbel** everywhere. Never use the reference app's name as a project term.

## Next

Nothing is queued. Likely next steps, each on the user's word: push the branch; release `bimbel/v0.1.0` (inspect remote tags first, lightweight tag only); deploy (separate authorization; set `AUTH_PEPPER` and `SETTINGS_KEY`, create the first admin, run `bun run seed -- --url <worker>` only for a demo). Anything new starts from SPEC.md and a new PLAN phase.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`), `settings.ts`, `contract.ts` (types and input parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain (`branches`, `staff`, `students`, `teachers`, `assign`, `schedule`, `billing`, `payments`, `tariffs`, `autobilling`, `cash`, `attendance`, `kiosk`, `token`, `dashboard`, `audit`), `app/` (React pages), `routes/` (thin API routes, SPA pages, public `/`, `/k/:token`, `/kiosk`), `seed.ts`, tests next to the code.
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav` (phone bottom bar, from the starter). The plugin serves `/`, `/app` and `/admin` (leaves for `/app`).
- Roles are resolved in the Durable Object on every call (`actorOf`); `GET /api/bimbel/me` and the `session` hook only hide menu entries.
- The rules to remember are in [AGENTS.project.md](../../AGENTS.project.md): hidden settings, public kiosk routes, seed, dev tips.

## Good to know

- Dev: `bun run dev -- --port 5180`; local account `admin` / `Password123!@#`. A new component file with new Tailwind classes needs a dev-server restart; stop the server by its PID (`ss -ltnp | grep :5180`), not `pkill`. Local data has demo branches, a teacher `g-001` and a branch admin `admin-sby` made by hand during the work (passwords changed: `Guru-password-456!`, `Staff-password-456!`). Do not reset `.wrangler/state` unless asked.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`). The last sweep (every page, three roles, 1280 and 360 px) was clean.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels (the starter's page, unchanged).
- Prototypes (`docs/bimbel/prototypes/`, `spec-interactive.html`) are the visual reference; serve `docs/bimbel` with `python3 -m http.server`.
- Reference source: `opensrc path imismaindra/SIMANLES` (behaviour only).
