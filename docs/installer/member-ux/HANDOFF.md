# Member UX handoff

**Branch:** `usecase/installer`. Phases 1–3 complete locally. Not pushed or deployed. See [PLAN.md](./PLAN.md) for task status and evidence.

## Resume

Read the [project handoff](../HANDOFF.md), [project rules](../../../AGENTS.project.md) and [SPEC.md](./SPEC.md). Next: **Phase 4, task 4.1**. Match the landing brand on the member and login/signup surfaces through project hooks. Preserve uploaded branding and theme-color behavior; do not change admin or shared starter files. The demo serves its own HTML, so check real auth pages and project head styles with the local Worker, not just the demo.

## Current behavior

- Opening a ready app does not need a management connection. `app/Home.tsx` keeps the existing task query keys; only the active task mounts. Keep the shared drawer, focus restoration, upgrade/removal guards, and distinct data backup and recovery-kit actions. The Cloudflare account menu keeps vault recovery available while first-time sync help is contextual.
- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app?connection=none), the [management overview](http://127.0.0.1:5299/app?view=3), [catalog](http://127.0.0.1:5299/app/pasang) and [accounts](http://127.0.0.1:5299/app/akun). It uses fictional data without a Worker or real authorization. External navigation, real packages, kit reads and writes are intentionally blocked. Do not enter credentials.
- Verification used browser emulation and local fixtures. Live OAuth, deployments, physical-device testing and the participant walkthrough remain outstanding. See project handoff for OAuth scope prerequisites.
