# Handoff

## Where the work stands

- Phase 0 done: research of the reference products, `SPEC.md`, `PLAN.md`, `AGENTS.project.md`, and the
  interactive prototype `docs/family/prototype/index.html`.
- The product is self-hosted (one deployment per family, decided by the user on 2026-12-02). An earlier draft
  with trial, price, and payment is in git history only.
- Members join through invitation links in v1 (SPEC 3.1, chosen by the user).
- Recipes, meal plan, and shopping adopt `usecase/ai-agent-meal-helper`'s data shape; an optional assistant (in-app
  chat with the family's own provider, plus MCP tools per plugin) is SPEC 4.8 and PLAN phase 6.
- Realtime across devices is a core requirement (SPEC 4.2, PLAN 1.4), built on catatbareng's pattern.
- Project named: Worker `family`, Durable Object class `FamilyDb`, `appName` "Rumah Kita" (working name).
- No feature code yet. `home` and `notes` are still enabled; phase 1.1 changes that.
- Committed on `usecase/family`, not pushed (pushing waits for the user).

## Next

PLAN step 0.6: the user answers the open questions in SPEC 9 (name, worship in v1). Then
phase 1, step 1.1.

## Good to know

- The worktree lives at `.claude/worktrees/family` in the main checkout.
- The prototype is one static HTML file with sample data and no network calls; open it directly in a browser.
  It is also published as a private claude.ai artifact (link in the session that made it, not stored here).
