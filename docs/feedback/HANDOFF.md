# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- 2026-12-02: FeedLog studied (source in `~/.opensrc/repos/github.com/linkcraftstudio/feedlog/main`). SPEC, PLAN, this
  file, `AGENTS.project.md`, and the prototype (`docs/feedback/prototype/index.html`) written.
- `bun run init-project feedback --app-name "Feedback"` done (Worker `feedback`, class `FeedbackDb`); the check passes.
- Nothing of the plugin is built. Spec, plan, and prototype are committed and pushed to `origin/usecase/feedback`.
  The user asks for commits and pushes explicitly.
- The branch lives in the worktree `.claude/worktrees/feedback` of the main checkout; the main checkout stays on `main`.
  Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Ask the user the open questions in SPEC ("Open questions"), then phase 0 in PLAN.

## Good to know

- The prototype is one static HTML file with fake data; open it in a browser. It is not loaded by the app. A private
  copy is published at https://claude.ai/artifact/YJkadFoudydggavcECC4xv (slug `fd85ccad-6045-44de-87b1-ac18449996df`);
  republish it with `publish_files` after editing the file.
- The AI settings pattern (OpenAI-compatible, secret API key, env `AI_API_KEY` wins) comes from
  `usecase/ai-agent-meal-helper` (`src/features/ai/settings.ts`); copy the approach, not the plugin (it is not on `main`).
- Realtime and alarm patterns: `usecase/ruangtim` (`fetch` hook sockets, `rt_jobs`).
