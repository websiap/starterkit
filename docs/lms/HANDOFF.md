# Handoff: LMS (`usecase/lms`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/lms/SPEC.md`, `docs/lms/PLAN.md`. Updated 2026-11-30.

## Where things stand

- Branch `usecase/lms` created from `main` at `de146f9`, worktree `../websiap-starterkit-lms`. `init-project lms` ran
  (Worker `lms`, class `LmsDb`, app name "Zaduna Member"). Nothing else is implemented.
- SPEC and PLAN written; not committed yet, not pushed.
- **Next**: PLAN phase 0 (config, plugin skeleton, migration), when the user asks to start.

## Good to know

- Reference app: `~/Projects/ahwal-course`. A copy of the production database is `~/Projects/ahwal-course/zadunamember.db`
  (gitignored there). It holds personal data: never copy it into this repository, never print usernames or hashes in
  logs or docs.
- Only 7 accounts are imported (2 admins, 5 members with enrollments); none needs a username change.
