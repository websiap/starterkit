# InfaqLink adaptation

Approved: 2026-11-13. Branch: `usecase/infaqlink`, based on starter `main`. Source: `../infaq-dakwah`, branch `rewrite/waku`, commit `d8d36ab` (including its local POP status fix).

## Scope

Port all source behavior to the existing Hono + React + Cloudflare Durable Object application: donation gate and voluntary skip; public material links; Duitku QRIS and POP; payment status with hibernating WebSockets, visibility refresh and polling fallback; verified webhooks and expiry alarms; vouchers; transaction filtering, cancellation, recheck and archival; dashboard, reports and CSV exports; audit trail; administrator management; configurable gate, brand and logo; encrypted Duitku settings; legacy data import; deployment per institution.

No Waku runtime or RSC. No copying source secrets, local databases, deployment tokens or untracked `sites/`. Preserve the user's untracked `docs/ai-agent-product/`. Do not deploy or make live payments without separate authorization.

## Architecture

- Retain starter Hono routing, React SPA tooling, protected-by-default APIs, auth/password/session engine, settings registry and existing UI primitives.
- One project-named Durable Object `InfaqlinkDb`, binding `DB`, instance `main`; append named `infaqlink_*` migrations to the starter migrations. Existing starter tables are not rewritten.
- Donation logic lives in the `infaqlink` plugin (`src/features/infaqlink/`), porting the source payment state machine, Duitku protocol, queries and validation rather than inventing replacements. Its `plugin.ts` exposes typed RPC operations. Reuse starter `users` for administrators and require admin authorization for all management APIs.
- Preserve public URLs `/`, `/l/:id`, `/links`, `/status/:orderId` and source payment API URLs. Explicitly allow only required public API methods; all admin APIs retain starter authorization. Duitku form callbacks are exempt from JSON/origin write checks, not from signature/amount validation.
- Public source React components become a client entry mounted in a Hono-rendered shell; React Router replaces Waku navigation. Server supplies public bootstrap data or public read endpoints. No server-only modules in the browser bundle.
- Admin pages become client pages using React Query and thin Hono APIs. Reuse source views/charts/filters/export behavior, starter shell and `/admin/users` for account management. Infaq settings at `/admin/pengaturan`; generic starter settings at `/admin/settings` use the same storage/crypto infrastructure rather than another database.
- Branding, gate and encrypted provider configuration preserve source validation, logo size limits, admin password confirmation, connection testing and previous-webhook-key grace period. Admin overrides take precedence over per-site `BRAND` seed and defaults.
- Deployment uses the starter Vite Worker build and emits site-specific Wrangler configs. Separate Worker/DO per institution; never reuse a source deployed Ledger namespace automatically. Imports are explicit, authenticated and idempotent.

## Verification

Typecheck and production build; focused existing/adapted payment, settings, reporting, auth/access and deployment checks. Exercise real local Hono routes in workerd for setup/login, links, vouchers, payment creation errors, webhook rejection, reports/export, branding and import. Browser proof for public gate, skip/link navigation, status and authenticated admin surfaces. Gateway network calls use isolated deterministic test doubles only in checks; no fake payment fallback in application code. Live Duitku settlement and production deployment remain unverified unless credentials and authorization are supplied.
