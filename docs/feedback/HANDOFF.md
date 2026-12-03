# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- Spec, plan, and prototype are done and reviewed (PLAN's log). Do not review the spec again; build.
- 2026-12-03: **phase 4b built**, the product workspace (PLAN, SPEC "Staff pages"): `/app/produk` (`app/Products.tsx`)
  and `/app/produk/<slug>/<bagian>` (`app/ProductWorkspace.tsx`); Masukan, Bantuan, Rilis, and the product settings
  (`admin/ProductGeneral.tsx`, `AiSettings.tsx`, `WidgetSettings.tsx`) are its sections; the top-bar switcher is gone;
  old paths redirect (`app/LegacyRedirect.tsx`). Manual pass done (admin, member `anggota`, desktop, mobile, old links).
  Committed, not pushed.
- 2026-12-03: **phases 0 to 4 built**, each with its manual pass (PLAN). Phase 4, the AI agent: turn control, the
  agent's context, tool writes, saving, failing, takeover, hand-off, rules, and usage in `turns.ts` (all inside `Db`);
  the `FeedbackAgent` Durable Object and the model loop in `agent/agent.ts`, with `agent/client.ts` (OpenAI-compatible
  streaming), `agent/prompt.ts`, `agent/tools.ts`; the provider settings in `settings.ts`; event streams from the start
  and message routes (`http.ts`: `aiOn`, `agentStream`); the widget's live answer, cards, and "Bicara dengan tim"
  (`widget/app.tsx`, `portal/visitor-api.ts`); "Ambil alih" and cards in the Inbox; `/admin/feedback/ai`
  (`admin/AiPage.tsx`) and the product's AI and Aturan settings (`admin/AiSettings.tsx`); MCP `list_conversations` and
  `get_conversation`. Deviations are in PLAN's log.
- No real model yet (the user chose a fake provider for now): the phase 4 manual pass ran with `scripts/fake-ai.ts`;
  the pass with a real model is the one open item of phase 4.
- `bun run check` and `bun run test` pass (578 tests); `init-project --check` OK; `bun run build` OK.
- Phases 0 to 4 are pushed on `usecase/feedback` (9cc34144); later commits are local until the user asks to push. The user asks for pushes explicitly.
- 2026-12-03: **first release `feedback/v0.1.0`** (lightweight tag on 42a7ac7c, pushed alone) so the install can be
  tested. The Release workflow (run 47073515954) passed: check, test, `scripts/release.ts`, the artifact
  `feedback-0.1.0`, and the upload to the installer's R2 bucket under `feedback/0.1.0/` (zip, `.sha256`,
  `release.json`). No GitHub Release was published and the Worker was not deployed (both need an explicit request).
  An installed copy has the AI off until a provider is set in Admin > Pengaturan > Asisten AI.
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback`; the main checkout stays on
  `main`. Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- The user tests the install of `feedback/v0.1.0`; fix what they report, then release a patch (`feedback/v0.1.1`).
- Phase 5: the user picks which options to build and in what order (PLAN, "Phase 5"); ask before building.
- When the user has a model: set it in Admin > Pengaturan > Asisten AI, press "Uji koneksi" on `/admin/feedback/ai`,
  and do the manual pass with a real model (PLAN's last phase 4 item).

## Good to know

- Local member account: `anggota` / `Password456!@#x` (made by the phase 4b manual pass).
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
- AI locally: `bun scripts/fake-ai.ts` (port 5390), then Pengaturan > Asisten AI: base URL
  `http://localhost:5390/v1`, any key, model `fake`; the local data already has these. Keywords in the visitor's
  message pick its tools (see the file's header); "gagal" makes it fail. Manual pass script:
  `<scratchpad>/pw/phase4.mjs`.
- Agent tests stub `globalThis.fetch` for the provider's URL; the Durable Objects run in the test isolate, so the
  stub reaches `FeedbackAgent` too.
- A new migration needs a dev server restart (the Durable Object runs migrations when it starts).
- Code to reuse from `main` and other branches: SPEC, "Reuse".
- Releasing: push the branch first, then a lightweight tag `feedback/v<version>` on that commit, pushed alone
  (AGENTS.md, "Releasing a project branch"). `.github/workflows/release.yml` refuses a tag whose commit is not on
  `origin/usecase/feedback`. Watch it with `gh run list --workflow release.yml`.
