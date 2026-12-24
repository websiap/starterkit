# Handoff: RuangUjian

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/ruangujian`, in the worktree `../websiap-starterkit-ruangujian`. **Not pushed**: the starter's repository is public, so push only when the user agrees.
- Current goal: prototypes of the main screens (PLAN phase 0). SPEC was approved on 2026-12-25. No app code yet.
- Uncommitted or half-done: none.
- Checks: `init-project --check`, `check`, and `test` passed when the project was made (758 tests); only documents changed since.

## Next

1. Prototypes of the main screens (`websiap-prototype`): the exam on a phone, monitoring, the question editor with import, the first-run wizard.
2. `PLAN.md` (`websiap-plan`); it is still the template.

## What exists

- Documents only. `prototypes/` and `phases/` still hold the template's examples.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
- SPEC names what to copy from other `usecase/*` branches (section 1, Reuse); read those files with `git show origin/usecase/<name>:<path>`.
- R2 is a new binding: `FILES`, bucket `ruangujian-files` in `wrangler.jsonc`, its type in `src/project/env.d.ts`. Added in the build, not yet there.
- Risky parts, to prove early: one row per save (TC-23), no key in any response (TC-18), 300 participants (TC-37).
