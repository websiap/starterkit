# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where things stand

- Spec, plan, and prototype are done and reviewed (PLAN's log). Do not review the spec again; build.
- 2026-12-04: **phase 5b built**, the AI usage page (PLAN "Phase 5b", deviations in PLAN's log): migration
  `feedback_0006_ai_prices`; `aiUsageReport`, `setAiPrice`, `deleteAiPrice` in `turns.ts`; `GET /api/admin/feedback/ai`
  takes `days` and `offset` and answers `report`; `/api/admin/feedback/ai/prices`; `admin/AiPage.tsx` (tiles, daily
  chart, product table, model prices), `admin/usage.ts` (sums and formats), the summary in `admin/AiSettings.tsx`.
  Tests in `usage.test.ts`. Manual pass done (desktop, mobile, periods, product filter, a price set and removed,
  workspace summary).
- 2026-12-04: **phase 5a built**, website as knowledge (PLAN "Phase 5a", deviations in PLAN's log): migration
  `feedback_0005_web`; `crawl.ts` (fetch within limits, robots.txt, sitemaps, HTMLRewriter text) and `web.ts` (sites,
  pages, the `web_crawl` job steps, `searchWeb`, `webPage`); `jobs.ts` runs handlers with a network stage; the agent's
  `search_help` also finds pages, `read_page`, `cite_sources` with `page_ids`, `page` cards in the widget and Inbox;
  the workspace section `website` ("Sumber website", `admin/WebSettings.tsx`); routes under `/api/admin/feedback/web`.
  Tests in `web.test.ts` and `agent.test.ts`. Manual pass done (desktop, mobile, widget, Inbox, re-crawl, delete).
- 2026-12-03: **phase 4b built**, the product workspace (PLAN, SPEC "Staff pages"): `/app/produk` (`app/Products.tsx`)
  and `/app/produk/<slug>/<bagian>` (`app/ProductWorkspace.tsx`); Masukan, Bantuan, Rilis, and the product settings
  (`admin/ProductGeneral.tsx`, `AiSettings.tsx`, `WidgetSettings.tsx`) are its sections; the top-bar switcher is gone;
  old paths redirect (`app/LegacyRedirect.tsx`). Manual pass done (admin, member `anggota`, desktop, mobile, old links).
- 2026-12-03: **phases 0 to 4 built**, each with its manual pass (PLAN). Phase 4, the AI agent: turn control, the
  agent's context, tool writes, saving, failing, takeover, hand-off, rules, and usage in `turns.ts` (all inside `Db`);
  the `FeedbackAgent` Durable Object and the model loop in `agent/agent.ts`, with `agent/client.ts` (OpenAI-compatible
  streaming), `agent/prompt.ts`, `agent/tools.ts`; the provider settings in `settings.ts`; event streams from the start
  and message routes (`http.ts`: `aiOn`, `agentStream`); the widget's live answer, cards, and "Bicara dengan tim"
  (`widget/app.tsx`, `portal/visitor-api.ts`); "Ambil alih" and cards in the Inbox; `/admin/feedback/ai`
  (`admin/AiPage.tsx`) and the product's AI and Aturan settings (`admin/AiSettings.tsx`); MCP `list_conversations` and
  `get_conversation`. Deviations are in PLAN's log.
- The local data now has a real provider (`cx/gpt-6.2-sol`, set by the user in Pengaturan > Asisten AI). The phase 5a
  manual pass used it for a website answer; the full phase 4 pass with a real model (PLAN's last phase 4 item) is
  still open.
- `bun run check` and `bun run test` pass (605 tests); `init-project --check` OK.
- Phases 0 to 5b are pushed on `usecase/feedback` (31c2c17b). The user asks for pushes explicitly.
- 2026-12-04: **phase 5c built**, semantic search (PLAN "Phase 5c", deviations in PLAN's log): migration
  `feedback_0007_semantic` (`fb_semantic`, the rowless `fb_chunk_vectors` and `fb_vector_deletes`, triggers that queue
  the `vector_sync` job); `vectors.ts` (the only code on `env.AI` and `env.VECTORS`, with a test double);
  `semantic.ts` (switch, sync steps, `chunkHits`); `search_help` fuses keyword and semantic lists (`fuseRanked`,
  `semanticSearch` in `agent/tools.ts`); `PUT`/`POST /api/admin/feedback/ai/semantic`; the "Pencarian semantik" card
  on `/admin/feedback/ai`. Bindings `AI` and `VECTORS` in `wrangler.jsonc`; `src/project/installer.json` holds the
  index shape (256, cosine, `product_id` number). Tests in `semantic.test.ts`. Manual pass done in local dev (the
  bindings fail there: the card shows "Workers AI gagal: Binding AI needs to be run remotely", desktop and mobile).
  Pushed and released as `feedback/v0.5.0`.
- 2026-12-04: **production pass** on `https://feedback.websiap-dev.workers.dev` (v0.5.0, the user's admin `fadlee`):
  real Workers AI and Vectorize index 19 of 19 chunks with no error; the real model (`cx/gpt-6.2-sol`) answered 11
  widget scenarios (paraphrases with no shared keyword, an `aiAllowed: false` article and a draft kept out, voting and
  commenting an existing post, creating a post, a handoff, a question no article answers, English). Test data on the
  product "Websiap" there: articles 1 to 9, posts 2 to 6, conversations 1 to 11. Fixed after it, committed and **not
  pushed then**: the "Terindeks" bar turned red at 19 of 19 (`LimitBar progress`), and a message time ahead of the
  device's clock read "dalam 2 detik" (`ago` clamps to "sekarang").
- Agent behaviour seen there, then fixed (not checked against the real model yet): a
  follow-up "iya tolong dicatat" voted again and commented the post's own text (earlier replies now reach the model
  with `[Recorded in this reply: ...]`, and a repeated vote answers a note, no card); a vote and a comment on one post
  showed two cards (one per post now); replies mixed "kamu" and "Anda" (the prompt asks for "kamu", like the widget).
  About 16 000 input tokens per turn is expected (2 to 4 model rounds, each resending prompt, tools, and results).
- 2026-12-04: **phase 5d built**, "Uji asisten" (PLAN "Phase 5d", deviations in PLAN's log), pushed and released as
  `feedback/v0.6.0` (not deployed): migration `feedback_0008_ai_tests`; `agent/trial.ts` (`runAiTest`, `testWrites`); `modelLoop`,
  `turnMessages`, `turnState` in `agent/agent.ts`; `FeedbackWrites`/`runWrites` and the `trace` callback in
  `agent/tools.ts`; `productContext` and `recordAiTest` in `turns.ts`; `POST /api/admin/feedback/products/:id/ai-test`;
  `admin/AiPlayground.tsx` under the AI settings card; the "Uji asisten" line on `/admin/feedback/ai`. Tests in
  `ai-test.test.ts`. Manual pass done in local dev with the real model (desktop, mobile). The installer fix for
  metadata index types (`usecase/installer` 216fbf43) was handled by the user.
- Work outside this branch for 5c: `main` (bae5bbfa, pushed: Vectorize shapes in `release.json`, remote bindings off
  in dev, preview, and tests) and `usecase/installer` (pushed: the `ai` and `vectorize` bindings; not released or
  deployed; the user allowed the `vectorize.write` OAuth scope and checked the token link).
- Releases (lightweight tags, pushed alone): `feedback/v0.1.0` on 42a7ac7c (phases 0 to 4, run 47073515954),
  `feedback/v0.2.0` on 082f0149 (phase 4b, run 47115824339), `feedback/v0.3.0` on 16e4855c (phase 5a, run
  47229130673), `feedback/v0.4.0` on 31c2c17b (phase 5b, run 47231689923), `feedback/v0.5.0` on 0a6a3084 (phase 5c, run
  47300414485), `feedback/v0.5.1` on adf8e25b (fixes from the production pass, run 47305478186), and `feedback/v0.6.0` on ce63b236
  (phase 5d, run 47315397398). v0.5.0 binds Workers AI and Vectorize: only the new installer (not deployed yet) can install it. Each Release workflow passed: check, test, `scripts/release.ts`, the artifact
  `feedback-<version>`, and the upload to the installer's R2 bucket under `feedback/<version>/` (zip, `.sha256`,
  `release.json`). No GitHub Release was published and the Worker was not deployed (both need an explicit request).
  An installed copy has the AI off until a provider is set in Admin > Pengaturan > Asisten AI.
- The branch lives in the worktree `/home/fadlee/Projects/websiap-starterkit-feedback`; the main checkout stays on
  `main`. Never use a bare `git stash` (the stash is shared between worktrees).

## Next

- Agreed with the user (2026-12-04), in this order:
  1. Phase 5c's real-index pass is done in production (above). The installer with `ai` and `vectorize` support must
     be deployed before anyone can install `feedback/v0.5.0` with it: older installers refuse it.
  2. The UI and agent fixes are released as `feedback/v0.5.1`; the user upgraded production to it. Repeat scenarios E
     and F of the production pass (`<scratchpad>/prod/chat.ts`) to check the agent fixes with the real model.
  3. Phase 5d is released as `feedback/v0.6.0`. After the user upgrades production: its production pass ("Uji asisten"
     with semantic search on: "semantik" labels in the trace).
- The user tests installs of `feedback/v0.2.0` / `v0.3.0`; fix what they report.
- Other phase 5 options still open: email, images, AI changelog draft.
- The manual pass of phase 4 with the real model now set: press "Uji koneksi" on `/admin/feedback/ai`, then the
  phase 4 flows (PLAN's last phase 4 item).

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
  `http://localhost:5390/v1`, any key, model `fake` (the local data has the user's real provider now; do not change
  it without asking). Keywords in the visitor's message pick its tools (see the file's header); "gagal" makes it
  fail; it reads and cites a website page when that is the best hit.
- Website crawl locally: the alarm fetches from the dev server's Durable Object, so `http://localhost:<port>` works
  (`parseSiteUrl` accepts `localhost`). Steps run 1 s apart. The local data has the site `http://localhost:5310/` on
  "Kasir Pintar Pro" from the manual pass (`<scratchpad>/pw/host.ts` served it with the widget host page on :5300);
  its weekly re-crawl fails when nothing serves that port. Tests make crawl jobs due and run the alarm in a loop
  (`crawl()` in `web.test.ts`).
- HTMLRewriter's `Element` has no `canHaveContent` in the types: `onEndTag` throws for an element without an end tag,
  which `crawl.ts` catches.
- Agent tests stub `globalThis.fetch` for the provider's URL; the Durable Objects run in the test isolate, so the
  stub reaches `FeedbackAgent` too.
- A new migration needs a dev server restart (the Durable Object runs migrations when it starts).
- Code to reuse from `main` and other branches: SPEC, "Reuse".
- Releasing: push the branch first, then a lightweight tag `feedback/v<version>` on that commit, pushed alone
  (AGENTS.md, "Releasing a project branch"). `.github/workflows/release.yml` refuses a tag whose commit is not on
  `origin/usecase/feedback`. Watch it with `gh run list --workflow release.yml`.
