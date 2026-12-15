---
name: websiap-plan
description: Turn a websiap project's approved SPEC into docs/<project>/PLAN.md, a phased build plan with exit criteria tied to acceptance checks, and keep its status and progress log current. Use when the user asks for a plan, roadmap, phases, or next steps, or when SPEC changes.
---

# Plan the build

`docs/<project>/PLAN.md` says in what order the app is built and how each phase is proved. It follows `SPEC.md`; it never adds requirements. The template came with `bun run new-project` (also in the starter: `templates/project/docs/PLAN.md`).

## When to use

- SPEC is approved (or approved in part) and work is about to start.
- SPEC changed, a phase finished, or the order must change.

## How

1. Read the handoff, SPEC, and the current PLAN. Do not plan a feature SPEC does not have.
2. Keep **0. Project setup** first: the repository, SPEC approved, prototypes reviewed, plugins the app does not need disabled.
3. One phase per feature or tight group of features, in dependency order (data other phases need comes first). Each phase:
   - names the plugin it adds or changes (`src/features/<plugin>/`);
   - lists its steps as checkboxes, small enough for one session each;
   - ends with `Exit:` (what works, observably) and `Tests:` (the SPEC `TC-xx` ids it proves).
4. When a phase needs a new filter or slot in the starter, add a step "needs the starter first" with what to ask for; the phase waits for it (see `websiap-sync-upstream`).
5. Large projects: put a phase's detail in `phases/F<n>-<name>.md` (copy `phases/F0-example.md`: Goal, Status, Data, Rules, Db methods with their kind, Screens, Steps) and keep one line per phase in PLAN.
6. Keep **Last. Release** at the end (see `websiap-release`), and **Later** for ideas the user deferred.

## Keeping it current

- Tick a step only when its code is committed and `bun run check` and `bun run test` pass.
- Update the status line at the top (`Phase <n>, step <m>` or `done`).
- Add one dated line to **Progress log** per session or finished phase: what was done and the commit. History lives there and in git, not in the handoff.

## Rules

- PLAN is in English; it names Indonesian UI text only when quoting SPEC.
- Reuse first: before a step, check the starter (`src/features/`, `README.md`, `docs/plugins/SPEC.md`) and earlier projects for a piece that exists; name it in the step.
- No step edits a starter file (`bun run init-project --check` refuses it); a project changes the starter through `src/project/`, its own plugins, and filters.
- A changed SPEC decision updates the affected phases the same day.

## Done when

- Every SPEC feature is in a phase; every `TC-xx` is named by one phase's `Tests:`.
- The status line and the handoff (`websiap-handoff`) say the same next step.
