---
name: websiap-handoff
description: Rewrite docs/<project>/HANDOFF.md so the next session, on any computer or agent, knows where the work stands and what to do next. Use at the end of every work session, when work stops mid-step, before switching tasks, and first thing when picking up a project.
---

# Hand off the work

Work moves between sessions, computers, and agents, so where it stands lives in the repository, not in an agent's memory. `docs/<project>/HANDOFF.md` (from the template that `bun run new-project` copies) is the first file to read and the last to write.

## When to use

- **Starting**: read it first, then `AGENTS.project.md`, SPEC, and PLAN (the reading order in `AGENTS.project.md`).
- **Stopping**: at the end of every session, when work stops mid-step, and before switching to another task.

## How

Rewrite the whole file; never append. Keep the sections:

1. **Where the work stands** (dated): repository and branch; the current goal; what is done but not pushed; what is uncommitted or half-done, by file; the last result of `bun run check` and `bun run test` (pass, or which test fails and why).
2. **Next**: the phase and step from PLAN, and the first concrete action. Point to PLAN for step status instead of repeating it.
3. **What exists**: the project's plugins, important files, and anything a newcomer would not find quickly.
4. **Good to know**: dev ports, tool quirks, known failures, decisions waiting on the user.

## Rules

- Commit it in the same commit as the work it describes. A session that ends with uncommitted work still rewrites it, so the state is visible.
- History belongs in PLAN's progress log and in git, not here: keep only what the next session needs.
- Never put secrets, tokens, or personal data in it.
- If the handoff disagrees with the repository (`git status`, `git log`), trust the repository and fix the handoff.

## Done when

- A new session could continue from the file alone, without the chat.
- Its "Next" matches PLAN's status line.
