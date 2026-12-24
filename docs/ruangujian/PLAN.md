# RuangUjian: build plan

Status: not started (2026-12-25). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- In the project's own repository, work on a branch and merge to `main` through a pull request; on a `usecase/*` branch of the starter, commit to that branch and never merge it into the starter's `main`. Take starter changes with `bun run sync-upstream`.
- One plugin per area of the app; `Db` methods, migrations, and tables start with its name. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made in the starter, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

<!-- Phases follow SPEC's features in an order that gives a usable app early. For a large project, keep one file per phase in phases/ (see phases/F0-example.md) and list them here as a table: Phase | File | Status. -->

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-25).
- [x] Prototypes for the main screens reviewed by the user (2026-12-25).
- [ ] Starter plugins the app does not need disabled in `src/project/config.ts` (from SPEC).

Exit: SPEC approved, prototypes reviewed.

### 1. <!-- first feature -->

- [ ] <!-- step: migration, Db methods, routes, page -->

Exit: <!-- what the user can do -->. Tests: <!-- TC ids from SPEC -->.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill).

## Later

<!-- Ideas agreed as out of scope for now. -->

## Progress log

- 2026-12-25: project created. <!-- Dated entries; mark user-driven changes "(user)". -->
