# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where the work stands (2026-12-31)

- Branch `usecase/feedback`, worktree `/home/fadlee/Projects/websiap-starterkit-feedback`. Phases 0 to 5d are built and
  released up to `feedback/v0.6.3` (tagged and on origin).
- **Prepared locally, not tagged or pushed:** release `0.6.4` on top of starter `main` (`38c03d5139`, PR #40 through
  #45: area link reloads, `publicSettings = false` opt-out, admin password check on admin account changes and rate
  limit on changing one's own password, data-table URL sync and search reset, MCP install guide and named manual tokens
  with expiry and top "Buat token" button, and `HEAD` support for plugin fallback pages).
- New migration since `feedback/v0.6.3`: `mcp_0004_token_names` (adds `name` column to `mcp_grants`).
- Added `src/features/feedback/upgrade.test.ts` (rewinds to `feedback/v0.6.3`, seeds starter data tables, `mcp_grants`,
  and all 24 `fb_*` data tables, upgrades, verifies every row stays intact and visitor sign-in, portal, widget, staff
  username hiding, and MCP connection listing still work).
- Added the `## 0.6.4` section at the top of `src/project/release-notes.md`.
- Note for a future starter/project check: `src/features/feedback/tools.ts` `consent.read` does not yet mention that
  MCP read access also covers support conversations (`feedback.list_conversations` and `feedback.get_conversation`,
  which include visitor names, emails, messages, and internal notes).
- `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2` pass (see release commit).

## Next

1. Review release `0.6.4` notes and commits, push `usecase/feedback`, then tag `feedback/v0.6.4` once approved.
2. The page draft on `usecase/installer` (`docs/installer/content/feedback.md`, "What does not work yet") still lists the
   sign-in name and "AI hidup": both are fixed in 0.6.3.
3. Still open: the fixes of the agent in 0.5.1 were seen working in the 0.6.0 production pass only; no email
   notifications, images, or AI changelog draft (the other phase 5 options).
4. Consider updating `consent.read` in `src/features/feedback/tools.ts` to mention support conversations (visitor
   details, messages, and internal notes).

## What exists

- `src/features/feedback/`: `posts.ts`, `inbox.ts`, `help.ts`, `changelog.ts`, `products.ts`, `turns.ts` (AI turns),
  `web.ts` and `crawl.ts` (websites the AI reads), `semantic.ts` and `vectors.ts` (Vectorize), `agent/` (the
  `FeedbackAgent` Durable Object), `portal/`, `widget/`, `app/` (staff pages), `admin/`.
- `staff-name.ts`: the only place that turns a team account into a name. A new read of `users` for a visitor goes
  through it with the product's name.
- Display names and Google: a Google sign-in fills `display_name` from the Google profile unless somebody set one
  (`display_name_custom`, `src/features/auth/server.ts`), so visitors see that name. An emptied name comes back at the
  next Google sign-in; to show only the product, set the product's name as the display name (the notes say so).
- `aiState` (`contract.ts`) with `ai_ready` (`GET /api/admin/feedback/products`): what the AI really does in a product.
- Production: `https://feedback.websiap-dev.workers.dev`, the user's own install, with test data on "Websiap".

## Good to know

- **The local data (`.wrangler/state`) has the user's real AI provider set.** A widget message there calls it when the
  product's AI is on. For browser checks use a copy: `git ls-files | tar` into `~/.cache/websiap-feedback/<name>`, link
  `node_modules`, and set it up with its own data. Do not change the provider without asking.
- `SEED_USER=admin SEED_PASSWORD=... bun run seed:demo http://127.0.0.1:<port>` makes Kasir Belugro (`kasir-belugro`)
  and Tumpiru (`tumpiru`); it keeps a product's AI off while it plays the conversations. The local data also still has
  the two demo products of the earlier seed, under their old names.
- Local accounts: `admin` / `Password123!@#`, member `anggota` / `Password456!@#x`.
- The app's `<main>` (starter, `SidebarInset`) has no `min-width: 0`: wide content widens the whole page. A page with
  wide content sets `[contain:inline-size]` on its root (`Inbox.tsx`, `AiPage.tsx`).
- `/app` and `/admin` are separate SPAs: a link from one to the other is a plain `<a href>`.
- Portal pages are the same for every visitor; the client entry re-reads with the visitor's token. Tokens live in
  `localStorage` under `fb:v:<slug>`, made on the first write.
- Playwright: `playwright-core` is not a dependency; import it from another folder, with `executablePath`
  `~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`. After a click that changes `?artikel=` or `?catatan=`,
  wait for the new form. Widget test pages: serve a page with the loader on :5300 (Kasir Belugro) or :5301 (Tumpiru),
  the seeded widget domains, and open it as `http://localhost:<port>`.
- AI locally: `bun scripts/fake-ai.ts` (port 5390), base URL `http://localhost:5390/v1`, any key, model `fake`; keywords
  in the message pick its tools (the file's header). Agent tests stub `globalThis.fetch`.
- Website crawls run from the dev server's Durable Object, so `http://localhost:<port>` works; steps are 1 s apart.
- "Check branches" runners stall for seconds at a time; the test that then passes its 5 s timeout differs per run: the
  page cap in `web.test.ts` (2026-12-30, it made some 800 round trips into the Durable Object; its loop now runs inside
  the object), in the next run two of the starter's MCP tests, which only `main` can change.
- A new migration needs a dev server restart. `HTMLRewriter`'s `onEndTag` throws for an element without an end tag,
  which `crawl.ts` catches.
- The prototype (`docs/feedback/prototype/index.html`) has a private copy at
  https://claude.ai/artifact/YJkadFoudydggavcECC4xv, which still shows the old demo names.
- `release.yml` refuses a tag whose commit is not on `origin/usecase/feedback`. v0.5.0 and later bind Workers AI and
  Vectorize: they need an installer that supports both.
- Never use a bare `git stash` (shared between worktrees).
