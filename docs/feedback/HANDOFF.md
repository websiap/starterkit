# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- Spec, plan, and prototype are done and reviewed (PLAN's log). Do not review the spec again; build.
- 2026-12-03: **phase 0 built** (PLAN, "Phase 0"): project config, plugin `src/features/feedback/` with migration
  `feedback_0001_core`, products (create, edit, logo, archive, encrypted SSO secret, settings JSON), boards (admin
  CRUD and reorder), visitor tokens and the rate limiter (server side; first used in phase 1), staff shell (product
  switcher in the top bar, `/admin/feedback/produk`, product page with Umum), temporary `/`, `/admin` redirect.
  `bun run check` and `bun run test` pass (536 tests). A Playwright run of create product → rename → recolour → list →
  `/admin` redirect passed with no console errors.
- Deviations from the spec are recorded in PLAN's log (switcher in the top bar, `fb_rate` columns, encrypted SSO
  secret, `none` close option, the prototype's colours).
- Everything is committed on `usecase/feedback`; **not pushed** (the user asks for pushes explicitly).
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback`; the main checkout stays on
  `main`. Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Phase 0's manual pass (PLAN, last item of phase 0), then phase 1 from its first item (posts, votes, comments). The
  first visitor write uses `requestVisitor` (Worker) and `ensureVisitor` (inside the write); rate limits use `allowed`
  in `http.ts`.

## Good to know

- `/app` and `/admin` are separate SPAs even with `areas: 'combined'`: a link from one to the other must be a plain
  `<a href>`, not a React Router `Link`.
- Local dev: `.dev.vars` (not committed) was created with random `AUTH_PEPPER` and `SETTINGS_KEY`; the local account
  `admin` / `Password123!@#` exists, with one product "Kasir Pintar Pro" (`kasir-pintar`) from the smoke run.
  `bun run dev -- --port 5199 --strictPort` was used (port 8787 is taken by another tool on this machine).
- Playwright: `playwright-core` is not a project dependency; install it in a scratch folder and launch Chromium with
  `executablePath: ~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`. The setup page's button is the form's
  `button[type=submit]`.
- The prototype is one static HTML file with fake data (`docs/feedback/prototype/index.html`). A private copy is at
  https://claude.ai/artifact/YJkadFoudydggavcECC4xv (slug `fd85ccad-6045-44de-87b1-ac18449996df`); republish with
  `publish_files` after editing it.
- Code to reuse from `main` and other branches: SPEC, "Reuse".
