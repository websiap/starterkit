# Keepit: project notes

Rules for this project branch (`usecase/keepit`). `AGENTS.md` (from `main`) still applies.

## Reading order

1. `docs/keepit/HANDOFF.md`: where the work stands and what is next.
2. `docs/keepit/SPEC.md`: what we build and the decisions behind it.
3. `docs/keepit/PLAN.md`: checklist, phase by phase.
4. `docs/keepit/COMPAT.md`: which Karakeep procedures we answer, against which app version.

## Rules

- Keepit is a server compatible with the Karakeep mobile app. Karakeep is AGPL-3.0: read its source only for the
  protocol (procedure names, shapes, error codes, behaviour). Never copy its code, tests, prompts, UI text, or images,
  and never use its name or logo in the product. Our tests are written from SPEC, not ported.
- One plugin, `src/features/keepit/`: `serverApi` prefix `/api/keepit-app` with `rootPaths` `api/trpc` and `api/assets`
  (what the app calls). Our web UI's own routes go under `/api/keepit/...`, where the starter checks the session. RPC
  methods are prefixed `keepit`; tables `kp_`; migrations `keepit_NNNN_<what>`.
- Routes under the `serverApi` prefixes check the Bearer API key themselves; nothing there trusts cookies. Public tRPC
  procedures are only `config.clientConfig`, `apiKeys.exchange`, and `apiKeys.validate`.
- tRPC procedures stay thin, like routes: parse with `contract.ts`, call `database(env).keepit...()`, shape the
  answer. SQL and ownership live in the server modules. A record the user may not see answers `NOT_FOUND`.
- Input parsers are `contract.ts` functions (no zod). Every date in an answer is a `Date`, `lists.stats` a `Map`
  (superjson carries them). IDs are strings.
- tRPC error messages are English (the app is English); our web UI and our own REST errors are Indonesian.
- Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before
  does not count. Lists are shared by email and signup proves no address, so only an admin adds people.
- API key secrets are never stored or logged: only `keyId` and an HMAC of the secret under `AUTH_PEPPER`.
- Asset bytes live in R2 (`FILES`) under `<userId>/<assetId>`: put the object, then write the row, and delete the object
  if the row fails. Never call R2 inside `write(...)`.
- A status is `pending` only while its job exists, and every job ends in `success` or `failure`: the app polls each
  second on `pending`.
- A procedure of a later phase that the app already calls answers an empty result, not `NOT_FOUND` (SPEC "Stubs").
- Network work (crawl, AI, embeddings) runs in `kp_jobs` through the plugin's `alarm`, never inside a `write(...)`. The
  FTS row is written in the same write as the bookmark. R2 objects are deleted by the trigger on `kp_assets`, so code only
  deletes the row.
- When the reference changes, update `docs/keepit/COMPAT.md` with the commit and app version checked.
