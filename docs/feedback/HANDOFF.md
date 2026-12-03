# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- Spec, plan, and prototype are done and reviewed (PLAN's log). Do not review the spec again; build.
- 2026-12-03: **phases 0 to 3 built**, each with its manual pass (PLAN). Phase 3: conversations and Inbox
  (`inbox.ts`), SSO identify, claim, logout, and visitor deletion (`identity.ts`, tokens checked in `sso.ts`), live
  sockets (`live.ts`, staff and widget), snooze jobs and the alarm (`jobs.ts`), the loader `/widget.js?p=` and
  `/widget/<slug>` (`widget/`: `loader.ts`, `boot.ts`, `bridge.ts`, lazy `app.tsx`), the staff Inbox (`app/Inbox.tsx`,
  `app/live.ts`, `app/StaffHeader.tsx`), and the product page's Widget and SSO tabs (`admin/WidgetSettings.tsx`).
  Deviations are in PLAN's log.
- `bun run check` and `bun run test` pass (568 tests); `init-project --check` OK; `bun run build` OK.
- Phases 0 and 1 are pushed on `usecase/feedback`; phases 2 and 3 are committed, not pushed. The user asks for
  pushes explicitly.
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback`; the main checkout stays on
  `main`. Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Phase 4 (AI agent) starts by choosing the AI provider and model for `.dev.vars` **with the user** (PLAN's first
  item): ask before building. Then `feedback_0004_agent`. Conversations already have the `ai` status, and the Inbox
  shows a placeholder where "Ambil alih" goes; `staffReply` refuses a reply in `ai` (409 `ai`).

## Good to know

- `/app` and `/admin` are separate SPAs even with `areas: 'combined'`: a link from one to the other must be a plain
  `<a href>`, not a React Router `Link`.
- Portal pages are the same for every visitor (SSR, no token on the server); the client entry asks `/votes?ids=` and
  re-reads a post with the visitor's token for their own marks. Visitor tokens live in `localStorage` under
  `fb:v:<slug>` and are made on the first write only (`portal/visitor-api.ts`).
- The file router registers `/p/:slug` without a trailing slash; the plugin's `routes/public/[...path].tsx` 301s a
  portal path with one.
- Local dev: `.dev.vars` (not committed) has random `AUTH_PEPPER` and `SETTINGS_KEY`; the local account `admin` /
  `Password123!@#` exists, with "Kasir Pintar Pro" (`kasir-pintar`, posts from the manual pass, seeded articles) and
  "RestoKu" (`restoku`, seeded posts, articles, and changelog). `bun run dev -- --port 5199 --strictPort` (port 8787 is taken by another tool on this machine).
  Seed: `SEED_USER=admin SEED_PASSWORD='Password123!@#' bun run seed:demo http://localhost:5199`.
- Playwright: React Router renders navigations in a transition, so after a click that changes `?artikel=` or
  `?catatan=`, wait for the new form (`getByRole('form', { name: 'Artikel baru' })`) before filling it.
- Playwright: `playwright-core` is not a project dependency; install it in a scratch folder and launch Chromium with
  `executablePath: ~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`. The setup page's button is the form's
  `button[type=submit]`. In tests the bootstrap admin is named `owner`.
- The prototype is one static HTML file with fake data (`docs/feedback/prototype/index.html`). A private copy is at
  https://claude.ai/artifact/YJkadFoudydggavcECC4xv (slug `fd85ccad-6045-44de-87b1-ac18449996df`); republish with
  `publish_files` after editing it.
- Widget manual pass: `bun run <scratchpad>/pw/host.ts` serves test host pages on :5300 (Kasir Pintar) and :5301
  (RestoKu), whose origins are the seeded widget domains; `?jwt=` on a host page identifies. The SSO secret of
  `kasir-pintar` was set by the manual pass (any 32+ characters; set a new one on the SSO tab to sign your own).
- A new migration needs a dev server restart (the Durable Object runs migrations when it starts).
- Code to reuse from `main` and other branches: SPEC, "Reuse".
