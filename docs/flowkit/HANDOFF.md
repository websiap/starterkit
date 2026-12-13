# Flowkit Handoff

## Where the work stands

- **Phase 0 complete (uncommitted, not pushed)** in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit` (branched from `main` at `4010eaef2`).
- Initialized project identity via `bun run init-project flowkit`:
  - Worker name: `flowkit` (`wrangler.jsonc`, `package.json`)
  - Durable Object class: `FlowkitDb` (`src/durable-objects.ts`, `wrangler.jsonc`)
- Created project planning and rules files:
  - `AGENTS.project.md`
  - `docs/flowkit/SPEC.md`
  - `docs/flowkit/PLAN.md`
  - `docs/flowkit/HANDOFF.md`
  - `docs/flowkit/spec-interactive.html` (published at `https://8ed799d2.ht-ml.app/`)
- No plugin code (`src/features/flowkit/`) or `src/project/config.ts` has been added yet; starter `main` behavior is still intact.

## Next

- Review and commit Phase 0 setup if desired, then start **Phase 1.1** in [PLAN.md](PLAN.md): create `src/features/flowkit/plugin.ts`, `contract.ts`, `settings.ts`, and `flowkit_0001_init` migration.
- Follow with **Phase 1.2–1.6**: AES-GCM connection encryption, eval-free `{{stepId.path}}` resolver, 7 core built-in apps (`webhook`, `scheduler`, `http`, `filter`, `formatter`, `delay`, `datastore`), linear engine + DO `alarm` job queue, and Workerd tests.

## What exists

- `wrangler.jsonc`, `src/durable-objects.ts`, `package.json` configured for `flowkit` / `FlowkitDb`.
- `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`.

## Good to know

- Automatisch reference source is cached locally via `opensrc` at `~/.opensrc/repos/github.com/automatisch/automatisch/main` (`opensrc path automatisch/automatisch`).
- Sibling `usecase/*` branches (`sapabot`, `qris-bridge`, `sheetapi`, `mailbox`, `server-manager`) already contain tested workerd implementations for DO `alarm` job queues, HMAC/WebCrypto, Telegram/WhatsApp, Google Service Account JWT, direct LLM `fetch()`, and rule matching — see `AGENTS.project.md` before implementing each piece.
- Local dev data will live at `.wrangler/state/v3/do/flowkit-FlowkitDb/`.
