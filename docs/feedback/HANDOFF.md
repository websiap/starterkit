# Handoff: Feedback (`usecase/feedback`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/feedback/SPEC.md`, and `docs/feedback/PLAN.md`.

## Where the work stands (2026-12-27)

- Branch `usecase/feedback`, worktree `/home/fadlee/Projects/websiap-starterkit-feedback`. Phases 0 to 5d are built and
  released up to `feedback/v0.6.2`.
- **0.6.3 is ready to release, committed and not pushed** (PLAN's log, 2026-12-27): sign-in names of the team hidden
  from visitors, "AI belum diatur" in the product list, Inbox width, invented demo names, and the notes in
  `src/project/release-notes.md`. No new migration of this plugin; the starter brought `auth_0006`, `auth_0007`, and
  `mcp_0003` since 0.6.2, so an updated install cannot go back.
- Nothing is uncommitted. `bun run check`, `bun run test`, and `bun run init-project --check` pass.

## Next

1. The user reviews 0.6.3, then: push the branch, and the lightweight tag `feedback/v0.6.3` alone (`websiap-release`).
2. The page draft on `usecase/installer` (`docs/installer/content/feedback.md`, "What does not work yet") still lists the
   sign-in name and "AI hidup": both are fixed in 0.6.3.
3. Still open: the fixes of the agent in 0.5.1 were seen working in the 0.6.0 production pass only; no email
   notifications, images, or AI changelog draft (the other phase 5 options).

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
- A new migration needs a dev server restart. `HTMLRewriter`'s `onEndTag` throws for an element without an end tag,
  which `crawl.ts` catches.
- The prototype (`docs/feedback/prototype/index.html`) has a private copy at
  https://claude.ai/artifact/YJkadFoudydggavcECC4xv, which still shows the old demo names.
- `release.yml` refuses a tag whose commit is not on `origin/usecase/feedback`. v0.5.0 and later bind Workers AI and
  Vectorize: they need an installer that supports both.
- Never use a bare `git stash` (shared between worktrees).
