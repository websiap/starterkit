# Member UX handoff

**Branch:** `usecase/installer`. Phase 1 completed locally, not pushed. No deployment. See [PLAN.md](./PLAN.md) for task status, checks and evidence.

## Resume

Read the [project handoff](../HANDOFF.md), [project rules](../../../AGENTS.project.md) and [SPEC.md](./SPEC.md). Next is **Phase 2, task 2.1**: show the catalog and details before connecting Cloudflare. In `src/features/installer/app/Installer.tsx`, fetching offers is already independent of the connection, but stage selection still requires one before showing the list. Separate reading an offer from `choose()`, which currently downloads the package. Preserve explicit upgrade targets, OAuth return links and hidden upgrades independently of the public catalog.

## Local preview

Run `bun run demo` and visit [the launcher](http://127.0.0.1:5299/app) or [the disconnected installer](http://127.0.0.1:5299/app/pasang?connection=none). Use `/app?view=1&tab=domain&connection=expired` for expired access. The default fake connection skips the current connection step. The preview uses the actual member components with simulated data, not a real session, Worker or database seed. It deliberately blocks package downloads, live Cloudflare operations and changes. Never enter real credentials. Use the real local Worker separately to check login and end-to-end integration.

Keep the approved brand and recovery decisions in the spec. The earlier [UI pass](../ui-ux/PLAN.md) and its outstanding physical-device checks are separate. Real OAuth and deployment remain unverified; see the project handoff before any real-account work.
