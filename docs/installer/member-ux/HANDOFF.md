# Member UX handoff

**Branch:** `usecase/installer`. Phases 1–2 complete locally, not pushed or deployed. [PLAN.md](./PLAN.md) tracks progress and verification.

## Resume

Read the [project handoff](../HANDOFF.md), [project rules](../../../AGENTS.project.md) and [SPEC.md](./SPEC.md). Next: **Phase 3, task 3.1**. In `src/features/installer/app/Home.tsx`, prioritize opening an existing ready app even when a newer version is available. Keep first setup primary for unconfigured apps. Separate reachability from the management connection and check the narrow cards. Next come task navigation and the Cloudflare destination label; keep legacy tab keys and OAuth return paths.

## Current behavior

- `app/Catalog.tsx` handles discovery, filtering and the `?app=` drawer. Only member installations can supply an unlisted upgrade in the catalog flow. `app/Installer.tsx` starts connection and download after an explicit choice, and handles OAuth callbacks separately. `app/Connect.tsx` is shared with account management; Domain remains API-token-only.
- Run `bun run demo`: [launcher](http://127.0.0.1:5299/app), [catalog without a connection](http://127.0.0.1:5299/app/pasang?connection=none), [expired Domain access](http://127.0.0.1:5299/app?view=1&tab=domain&connection=expired). The sample server uses fictional in-memory data. It has no OAuth client and intentionally refuses real downloads and writes. Never enter credentials. The browser-only OAuth and install fixtures used for verification are not running in the demo.
- Use the real local Worker for login and backend integration. Live OAuth, deployments, physical phones and participant tests remain unverified. Check the project handoff before any real-account work.
