# Handoff: UrunJawab

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-24)

- Branch `usecase/urunjawab`, local only: not pushed.
- Current goal: phase 0, last step of `PLAN.md` (`src/project/config.ts`), then phase 1. `SPEC.md` and the prototypes are approved (2026-12-24). No feature code yet.
- Uncommitted: none.
- Checks: `bun run check` and `bun run test` passed when the project was made; only documents changed since.

## Next

1. Phase 0, last step: `disabled`, `areas`, and `address` in `src/project/config.ts`.
2. Phase 1, first step: migration `urunjawab_0001_core` and `contract.ts`.

## What exists

- The starter as it is, with the app name in `src/project/config.ts`. `home` and `notes` are disabled in the plan's setup phase.
- Prototypes of every screen in the SPEC: `situs-*.html` (public site, frame in `assets/situs.js`), `app-*.html` (members and moderators), `admin-*.html`. Rules and seed data are in `assets/data.js`; the viewer is picked in the bar at the top.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- A local member without Google: turn on "Pendaftaran publik" while the login mode is still password, or add one on the users page.
- Not in the prototypes: daily limits, the 409 on a stale edit, paging, and SEO tags. The plan covers them.
- Prototypes: `python3 -m http.server -d docs/urunjawab/prototypes 8080`.
- Apache Answer's source, for behaviour only: `opensrc path apache/answer`.
