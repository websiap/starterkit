# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- 2026-12-02: FeedLog studied (source in `~/.opensrc/repos/github.com/linkcraftstudio/feedlog/main`). SPEC, PLAN, this
  file, `AGENTS.project.md`, and the prototype (`docs/feedback/prototype/index.html`) written.
- Same day: changed to **several products per deploy, one team** (the user's decision; another team deploys its own).
  SPEC (Decisions, Data, Staff pages, Settings), PLAN, and `AGENTS.project.md` updated. The prototype now has two
  products (Kasir Pintar with its own domain, RestoKu under `/p/restoku/`) and the whole staff app: product switcher,
  Inbox for all products, Masukan (table, sheet, merge, bulk status), Bantuan editor, Rilis, Produk (list, new product,
  tabs Umum, Portal, Widget, AI, Aturan, SSO), Asisten AI (provider and usage), and a Pengelola / Tim support toggle.
- 2026-12-03: spec reviewed and updated (PLAN's log lists the changes); prototype snippet changed to
  `widget.js?p=<slug>`, and the artifact copy republished.
- `bun run init-project feedback --app-name "Feedback"` done (Worker `feedback`, class `FeedbackDb`); the check passes.
- Nothing of the plugin is built. Spec, plan, and prototype are committed and pushed to `origin/usecase/feedback`.
  The user asks for commits and pushes explicitly.
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback` (a sibling of the main checkout, like the other project worktrees); the main checkout stays on `main`.
  Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Ask the user the open questions in SPEC ("Open questions": main domain and product domains, staff pages on product
  domains, first two products, AI provider), then phase 0 in PLAN. Phase 0 includes checking that the starter's
  same-Origin check and sessions work on a second host.

## Good to know

- The prototype is one static HTML file with fake data; open it in a browser. It is not loaded by the app. A private
  copy is published at https://claude.ai/artifact/YJkadFoudydggavcECC4xv (slug `fd85ccad-6045-44de-87b1-ac18449996df`);
  republish it with `publish_files` after editing the file. A Playwright smoke script for it can be rebuilt from the
  flows in PLAN's manual passes (Chromium at `~/.cache/ms-playwright/chromium-1243`).
- The AI settings pattern (OpenAI-compatible, secret API key, env `AI_API_KEY` wins) comes from
  `usecase/ai-agent-meal-helper` (`src/features/ai/settings.ts`); copy the approach, not the plugin (it is not on `main`).
- Realtime and alarm patterns: `usecase/ruangtim` (`fetch` hook sockets, `rt_jobs`).
