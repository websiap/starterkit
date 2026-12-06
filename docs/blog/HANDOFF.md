# Blog handoff

Updated: 2026-12-06
Branch: `usecase/blog` (worktree `../websiap-starterkit-blog`)

## Current state

- The branch was created from `origin/main` at `80f0d703`. Only documents exist: [SPEC.md](SPEC.md) (reviewed with
  the user), [DOMAIN.md](DOMAIN.md), [PLAN.md](PLAN.md), this file, and `AGENTS.project.md`. No code, and
  `init-project` has not run.
- Committed locally, not pushed.
- The design review is done; its decisions are in the SPEC's Decisions table and the PLAN log.

## Resume here

PLAN Phase 0, Step 0.1: `bun run init-project blog`.

## Open questions

- Accent color values and font stacks: the SPEC lists names only; pick the values in Phase 4.

## Useful context

- Reuse map: SPEC §7. Ruang CMS (`usecase/cms`, worktree `../websiap-starterkit-cms`) has the media, slug, route
  conflict, Markdown, recovery, and MCP tools code to copy.
- `cms/v0.1.0` (`fa01209f`) is the closest earlier version of this blog: posts, categories, and pages without Markdown.
- Settings have no color type: accents are a `select` of named presets.
- The starter's `saveSettings` needs a browser session; the agent's appearance tool uses `validateSetting`
  (`src/features/settings/contract.ts`) and `putSetting` (`src/features/settings/server.ts`) instead. No change on
  `main` is needed.
- MCP tools take `access: 'admin'` (`src/server/tool.ts`). The ticket upload route goes under the plugin's `serverApi`
  prefix, because the starter refuses a write without a same-Origin header elsewhere in `/api`.
- Local dev account: `admin` / `Password123!@#`, created on `/setup` when local data is new.
