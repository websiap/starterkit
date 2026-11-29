# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). Its node catalog for Step 2.1 is still a proposal. The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Step 1.1 is done and committed locally, not pushed. Nothing is deployed.

- `src/features/cms/content-types/contract.ts`: `parseDefinition`, `LIMITS`, and the API types. It normalizes key order and trims labels, so an export imports again without a new revision. The limits come from the prototype and are written in SPEC §1.
- `src/features/cms/content-types/server.ts`: list, detail with history, dry run, and activation. The Durable Object parses the raw definition itself, because routes pass it through unparsed. Activation re-runs the dry run in the same write and checks `expectedSchemaVersion` (0 for a new type). An identical definition adds no revision.
- Migration `cms_0004_content_types`: `cms_types` and `cms_schema_revisions`. The `cms` plugin now declares `after: ['auth']`, because `created_by` references `users`.
- Routes under `/api/admin/types`: `GET /`, `POST /` (activate `{ definition, expectedSchemaVersion }`), `POST /dry-run` (the body is the file), `GET /:id`, and `GET /:id/export`.
- Tests: `src/features/cms/content-types.test.ts`. The full suite passes (`bun run check`, `bun run test`).

The legacy post, category, and page features are untouched and still serve the site.

## Resume here

1. Push `usecase/cms` if the user agrees.
2. Start Step 1.2: entry identity and revision tables. Then add the data-based conflicts to `dryRunContentType`: required fields without values, removed or retyped fields that have values, and values the new rules reject. Also enforce `LIMITS.revisionBytes`.
3. No admin UI exists for types yet. Step 1.3 builds it on these routes.

## Useful context

- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Keep new writes behind the plugin write lock. Do not change applied migration names.
- `src/features/cms/cms.test.ts` covers the legacy admin boundary, content escaping, category deletion, page paths, and publication through ancestors. Use those behaviors as references for the Phase 3 built-in types.
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- The starter's `mcp` plugin is merged (`dbea196`). Phase 4 adds only `src/features/cms/tools.ts`. Credentials come from the starter (`docs/mcp/SPEC.md`).
