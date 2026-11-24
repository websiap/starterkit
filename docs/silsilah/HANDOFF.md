# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/silsilah` from `main` `0b87207`, in the worktree `~/Projects/websiap-starterkit-silsilah` (`bun install` done). Committed: `bun run init-project silsilah` (wrangler.jsonc, package.json, src/durable-objects.ts), `AGENTS.project.md`, and the docs under `docs/silsilah/`. **Uncommitted** (phase 0 scaffolding, ready to commit): `src/project/config.ts`, `src/project/env.d.ts`, `r2_buckets` with `PHOTOS` → `silsilah-photos` in `wrangler.jsonc`, `NOTICE.md`, and the PLAN and HANDOFF updates. **Not pushed.** `check`, `test` (372), and `build` pass.
- Phase 0 is done. No plugin code yet (`src/features/silsilah/` does not exist).
- The R2 bucket `silsilah-photos` does not exist anywhere yet: `bun run deploy` creates it. Local dev uses a simulated bucket.
- `docs/silsilah/spec-interactive.html` is the visual version of SPEC.md (Indonesian); SPEC.md stays canonical, so change both together. `docs/silsilah/prototypes/` holds static pages (Tailwind CDN, `assets/theme.js`), with a made-up family. Open them through a local server (`python3 -m http.server <port>` in `docs/silsilah`). The kinship terms in `prototypes/assets/data.js` are a small stand-in, not HERITG's resolver.

## Next

PLAN.md phase 1, first step: port `types.ts`, the validation parts of `domain.ts`, `relationshipRoles.ts`, and `birthOrder.ts` from HERITG into `src/features/silsilah/shared/`, with their tests. Then the migration `silsilah_0001_tree`. The spec is agreed (five questions decided as recommended on 2026-11-24).

## Good to know

- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (studied at commit `0bf58be`), into a scratch directory, not into this repository. The web app is `web/src`; the most valuable code is `layout.ts`, `scene.ts`, `connectionPlan.ts`, the `*Corridors.ts` routing, `kinship.ts`, `heritgArchive.ts`, `portability.ts`. Its backend is not in the repository.
- HERITG's landing page uses real historical people (Kartini's family); the prototypes here use a made-up family only.
- `bun run build` warns about missing `AUTH_PEPPER` and `SETTINGS_KEY` when `.dev.vars` is absent; it still builds.
