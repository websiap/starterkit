# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- 2026-12-02: FeedLog studied (source in `~/.opensrc/repos/github.com/linkcraftstudio/feedlog/main`). SPEC, PLAN, this
  file, `AGENTS.project.md`, and the prototype (`docs/feedback/prototype/index.html`) written.
- Same day: changed to **several products per deploy, one team** (the user's decision; another team deploys its own).
  SPEC (Decisions, Data, Staff pages, Settings), PLAN, and `AGENTS.project.md` updated. The prototype now has two
  products (Kasir Pintar and RestoKu, each under `/p/<slug>/`) and the whole staff app: product switcher,
  Inbox for all products, Masukan (table, sheet, merge, bulk status), Bantuan editor, Rilis, Produk (list, new product,
  tabs Umum, Portal, Widget, AI, Aturan, SSO), Asisten AI (provider and usage), and a Pengelola / Tim support toggle.
- 2026-12-03: spec reviewed and updated, then the open questions answered (PLAN's log lists both); prototype snippet changed to
  `widget.js?p=<slug>`, and the artifact copy republished.
- 2026-12-03 (later): second review applied to SPEC, PLAN, and `AGENTS.project.md` (PLAN's log lists it): tokens per
  browser, staff never vote, missing tables and columns added, R2 and `FeedbackAgent` moved out of phase 0. The
  prototype was not changed for it.
- 2026-12-03 (third review): votes stay where cast (exact unmerge), default collection in phase 2, later-phase columns
  added by later migrations, product logo as a BLOB (the `brand` pattern), fuller SSO claim, SPEC "Reuse" table, and
  the rule in `AGENTS.project.md` to check other branches first. Points 5 and 7–11 of that review are items in PLAN's
  phases. Do not review the spec again before building: start phase 0.
- 2026-12-03 (fourth check, Phase 0–1 blockers only): FKs to `users` are `ON DELETE SET NULL`, `fb_comments.author_kind`,
  browser-made visitor token hashed with the product id, `fb_posts.board_id` NOT NULL (PLAN's log). No blockers left.
- `bun run init-project feedback --app-name "Feedback"` done (Worker `feedback`, class `FeedbackDb`); the check passes.
- Nothing of the plugin is built. Spec, plan, prototype, and the second review are committed and pushed to `origin/usecase/feedback`.
  The user asks for commits and pushes explicitly.
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback` (a sibling of the main checkout, like the other project worktrees); the main checkout stays on `main`.
  Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Phase 0 in PLAN, from `src/project/config.ts`. The open questions are answered (SPEC, "Answered questions"): one
  domain, wildcard widget domains, AI off until phase 4, demo seed from the prototype's two products.

## Good to know

- The prototype is one static HTML file with fake data; open it in a browser. It is not loaded by the app. A private
  copy is published at https://claude.ai/artifact/YJkadFoudydggavcECC4xv (slug `fd85ccad-6045-44de-87b1-ac18449996df`);
  republish it with `publish_files` after editing the file. A Playwright smoke script for it can be rebuilt from the
  flows in PLAN's manual passes (Chromium at `~/.cache/ms-playwright/chromium-1243`).
- Code to reuse from `main` and other branches: SPEC, "Reuse".
