# Handoff: UrunJawab

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-24)

- Branch `usecase/urunjawab`, local only: not pushed.
- Current goal: prototypes of the main screens. `SPEC.md` is approved (2026-12-24). No feature code yet.
- Uncommitted: none.
- Checks: `bun run check` and `bun run test` passed when the project was made; only documents changed since.

## Next

1. Prototypes of the main screens (skill `websiap-prototype`): list, question, ask, review queue.
2. `PLAN.md` (skill `websiap-plan`). It is still the template.

## What exists

- The starter as it is, with the app name in `src/project/config.ts`. `home` and `notes` are disabled in the plan's setup phase.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/urunjawab/prototypes 8080`.
- Apache Answer's source, for behaviour only: `opensrc path apache/answer`.
