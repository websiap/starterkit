# Keepit: project notes

Rules for this project branch (`usecase/keepit`). `AGENTS.md` (from `main`) still applies.

## Reading order

1. `docs/keepit/HANDOFF.md`: where the work stands and what is next.
2. `docs/keepit/SPEC.md`: what we build and the decisions behind it.
3. `docs/keepit/PLAN.md`: checklist, phase by phase.
4. `docs/keepit/COMPAT.md` (from phase 0): which Karakeep procedures we answer, against which app version.

## Rules

- Keepit is a server compatible with the Karakeep mobile app. Karakeep is AGPL-3.0: read its source only for the
  protocol (procedure names, shapes, error codes, behaviour). Never copy its code, tests, prompts, UI text, or images,
  and never use its name or logo in the product. Our tests are written from SPEC, not ported.
- Two plugins: `src/features/keepit/` (all data, the tRPC router under `serverApi` `/api/trpc`) and
  `src/features/keepitassets/` (upload and download under `serverApi` `/api/assets`, calling `keepit` RPC methods; no
  tables of its own). RPC methods are prefixed `keepit`; tables `kp_`; migrations `keepit_NNNN_<what>`.
- Routes under the `serverApi` prefixes check the Bearer API key themselves; nothing there trusts cookies. Public tRPC
  procedures are only `config.clientConfig`, `apiKeys.exchange`, and `apiKeys.validate`.
- tRPC procedures stay thin, like routes: parse with `contract.ts`, call `database(env).keepit...()`, shape the
  answer. SQL and ownership live in the server modules. A record the user may not see answers `NOT_FOUND`.
- Input parsers are `contract.ts` functions (no zod). Every date in an answer is a `Date`, `lists.stats` a `Map`
  (superjson carries them). IDs are strings.
- tRPC error messages are English (the app is English); our web UI and our own REST errors are Indonesian.
- API key secrets are never stored or logged: only `keyId` and the peppered SHA-256 of the secret.
- Asset bytes live in R2 (`FILES`); a row and its object are created and deleted together (orphans by job).
- Network work (crawl, AI, embeddings) runs in `kp_jobs` through the plugin's `alarm` and `steps(...)`, never inside a
  `write(...)`. The FTS row is written in the same write as the bookmark.
- When the reference changes, update `docs/keepit/COMPAT.md` with the commit and app version checked.
