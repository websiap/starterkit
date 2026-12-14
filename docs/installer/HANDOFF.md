# Installer handoff

Read with [AGENTS.md](../../AGENTS.md) and [AGENTS.project.md](../../AGENTS.project.md). Branch: `usecase/installer`.

## Current work

Member UX Phases 1–3 and demo pushed through `3145862f9`. Phase 4 branding and browser review complete locally, not pushed or deployed. The original red WebSIAP assets in `public/brand/` supersede the house mark and indigo theme from `492c74d29`. Next: **4.3** (nontechnical participant walkthrough). Read [member handoff](./member-ux/HANDOFF.md), [plan and verification log](./member-ux/PLAN.md) and [spec](./member-ux/SPEC.md). This follows the [earlier UI pass](./ui-ux/PLAN.md); the new spec resolves its branding and backup/kit decisions. Do not repeat the starter work already synced from PR #18.

- `bun run demo` serves [sample apps](http://127.0.0.1:5299/app) on loopback with no local Worker state or real account. See [README](../../README.md) for limits. For Worker integration, use `bun run dev -- --port 5199` if 8787 is occupied. Never run dev and preview together.
- The member area includes a launcher, management sheet with a vertical task list and preserved deep links, catalog-first installer and Cloudflare accounts, encrypted vault and usage. CPU P99 is informational, not a quota share. [Accounts and usage](./accounts-usage-vault.md) · [Accounts and releases](./accounts-and-releases.md).
- Admin dashboard, releases and installation filters are outside this member pass. Keep the pending populated admin checks and physical Android/iOS checks from the earlier plan open. A simulated viewport is not a phone test.

## Before deployment

- **OAuth blocker:** enable both `vectorize.write` and `account-analytics.read` on the Cloudflare OAuth client before deploying, or OAuth may fail with `invalid_scope`. See [DEPLOY.md](./DEPLOY.md) §3. No deployment or remote tag is requested.
- Real-account checks remain: `wilayah` install (rate limits, headers, large manifest and package size), vault and usage vs Cloudflare including DO GB-seconds, Vectorize token link and index timing, backup export, R2/KV/Zone probes and OAuth return to the selected task. Local demo data cannot prove these.
- Preserve uploaded branding and fallback theme-color behavior. The starter brand test expects no fallback theme-color on login before an icon is uploaded. Run `bun run check`, `bun run test` and `bun run init-project --check` after code changes.
