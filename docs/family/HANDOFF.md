# Handoff

## Where the work stands

- Phase 0 done: research of the reference products, `SPEC.md`, `PLAN.md`, `AGENTS.project.md`, and the
  interactive prototype `docs/family/prototype/index.html`.
- The product is self-hosted (one deployment per family, decided by the user on 2026-12-02). An earlier draft
  with trial, price, and payment is in git history only.
- Members join through invitation links in v1 (SPEC 3.1, chosen by the user).
- Recipes, meal plan, and shopping adopt `usecase/ai-agent-meal-helper`'s data shape; an optional assistant (in-app
  chat with the family's own provider, plus MCP tools per plugin) is SPEC 4.8 and PLAN phase 6.
- Asset module `assets` (SPEC 4.9, PLAN 3.5–3.7): taxes, servicing, warranty, documents, value. It replaces the
  asset list once in `money` and the inventory and maintenance once in `house`.
- Every record in the prototype can be edited and deleted (SPEC 6), with the 409 conflict shown.
- Realtime across devices is a core requirement (SPEC 4.2, PLAN 1.4), built on catatbareng's pattern.
- Project named: Worker `family`, Durable Object class `FamilyDb`, `appName` "Keluarga Kita" (final).
- No feature code yet. `home` and `notes` are still enabled; phase 1.1 changes that.
- Pushed to `origin/usecase/family` on 2026-12-02 (spec, plan, prototype; no feature code).

## Next

Phase 1, step 1.1 (project config). Worship is not in v1: it is phase 8, after `family/v0.1.0`.

## Good to know

- The worktree lives at `../websiap-starterkit-family` (a sibling of the main checkout, like the other
  branches). It has no `node_modules` yet: run `bun install` before `bun run check` or `bun run dev`.
- The prototype is one static HTML file with sample data and no network calls; open it directly in a browser.
  It is also published as a private claude.ai artifact (link in the session that made it, not stored here).
