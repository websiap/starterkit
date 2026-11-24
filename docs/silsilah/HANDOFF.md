# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/silsilah` from `main` `0b87207`, in the worktree `~/Projects/websiap-starterkit-silsilah` (`bun install` done). Committed: `bun run init-project silsilah` (wrangler.jsonc, package.json, src/durable-objects.ts), `AGENTS.project.md`, and the docs under `docs/silsilah/`. **Not pushed.**
- No plugin code yet. The user asked for the spec, plan, visual spec, and prototypes first.
- `docs/silsilah/spec-interactive.html` is the visual version of SPEC.md (Indonesian); SPEC.md stays canonical, so change both together. `docs/silsilah/prototypes/` holds static pages (Tailwind CDN, `assets/theme.js` copied from usecase/mailbox, which equals the starter theme), with a made-up family. Open them through a local server (`python3 -m http.server <port>` in `docs/silsilah`). Every page and the main flows (three views, edit, add relative, 409 conflict, viewer role, import preview) were checked in headless Chromium with no console errors. The kinship terms in `prototypes/assets/data.js` are a small stand-in, not HERITG's resolver.

## Next

PLAN.md phase 0, last step: the project scaffolding (`src/project/config.ts`, `env.d.ts`, R2 binding, `NOTICE.md`). Then phase 1. The spec is agreed; its five questions were decided as recommended on 2026-11-24.

## Good to know

- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (studied at commit `0bf58be`). The web app is `web/src`; the most valuable code is `layout.ts`, `scene.ts`, `connectionPlan.ts`, the `*Corridors.ts` routing, `kinship.ts`, `heritgArchive.ts`, `portability.ts`. Its backend is not in the repository.
- HERITG's landing page uses real historical people (Kartini's family); the prototypes here use a made-up family only.
