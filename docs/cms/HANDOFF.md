# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

This session compared Payload CMS 3.94.2 and WebSiap CMS, then recorded the approved direction in [SPEC.md](SPEC.md). [PLAN.md](PLAN.md) tracks implementation status. A review then closed gaps in the specification: hierarchical types, slug scope, relation `onDelete`, entry deletion, binding resolution through the CMS fallback, draft media access, and revision retention. Later sessions aligned agent access with the starter's `mcp` plugin and added schema migrations (SPEC §1 "Schema migrations", PLAN Phase 5): AI drafts and dry-runs a migration through MCP, and only an administrator activates it in the browser. Because Ruang CMS has no production data, Phase 3 now replaces the legacy feature with built-in article, category, and page types instead of migrating data. A review artifact with diagrams and mockups mirrors the spec: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr. Those sessions changed documentation only and are pushed. Nothing was deployed.

The latest session added an interactive prototype in [prototypes/](prototypes/index.html), following the pattern of `usecase/silsilah` (Tailwind CDN with the starter's theme, `assets/shell.js`, state in sessionStorage). `assets/data.js` imitates the Durable Object write rules from SPEC.md and `assets/render.js` the template contract, so the screens behave like the spec: generated editor, import with dry run and expected schema version, revisions and conflicts, media access, template checks and preview, route bindings, MCP tools, and migration review. `index.html` lists a scenario per acceptance ID (CMS-01 to CMS-10). The prototype proposes the limits Step 1.1 leaves open (64 KB file, 256 KB revision, 100 options, `maxLength` defaults) and a node catalog for Step 2.1; treat them as proposals.

The code baseline is `2a5e07c`. The `cms` plugin serves the article, category, and hierarchical page features. Articles and pages store plain text and have one mutable record per item. No generic content type editor, template renderer, or CMS agent access exists on this baseline.

## Resume here

1. Read [SPEC.md](SPEC.md). For the intended screens, serve [prototypes/](prototypes/index.html) (for example `python3 -m http.server` in that folder).
2. Open [PLAN.md](PLAN.md) and start with Step 1.1.
3. Inspect current branch and starter changes before writing code. Keep the legacy public routes active during the first two phases so that the site keeps working; Phase 3 removes them without moving data.

## Useful context

- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Keep new writes behind the plugin write lock. Do not change applied migration names.
- `src/features/cms/cms.test.ts` covers the existing admin boundary, content escaping, category deletion, page paths, and publication through ancestors. Use those behaviors as migration references.
- Payload provides the field-to-form pattern. It does not accept JSON files as its native form configuration or let editors define arbitrary frontend templates.
- WebSiap CMS provides the JSON definition and record revision patterns. Ruang keeps content and templates in SQLite and only uses R2 for media bytes.
- The starter's `mcp` plugin is merged into this branch (`dbea196`). Phase 4 adds `src/features/cms/tools.ts` and nothing else for credentials: OAuth grants, consent, and revocation come from the starter (`docs/mcp/SPEC.md`).
