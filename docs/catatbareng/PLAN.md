# Implementation plan

## Design

Reuse the starter's single SQLite Durable Object as the coordination boundary for the shared household. Keep contracts/validation in `features/catatbareng/contract.ts`, synchronous SQL business operations in `features/catatbareng/server.ts`, thin protected API routes, and delegated Db RPC methods.

Store expenses with integer amounts, calendar dates, creator identity snapshots, category allocations and monotonic versions. Store categories with archive/version fields. Keep permanent operation receipts separate from expenses, so replay after deletion cannot resurrect an acknowledged entry. Transactions encompass allocations, receipts and expense changes. All domain operations revalidate the current session inside the Db operation.

Use hibernating WebSockets for invalidation only, not private expense payloads. Each notification causes an authenticated refetch; reconnect also refetches. Connection establishment and messages validate the session; writes revalidate connections before notifications. Reference: https://developers.cloudflare.com/durable-objects/best-practices/websockets/ (retrieved 2026-11-10). Persist first, notify after successful transaction. No separate realtime service.

Use native IndexedDB for account-keyed snapshot and pending creates. Stable UUID per operation, expected account identity in each replay, independent per-item errors. Keep session expiry distinct from network failure. Cache only the application shell/static assets in a native service worker; never cache API responses. A cached shell is not authorization. Offline loader uses explicitly retained local identity, while online server responses always take precedence. Logout guards pending work, clears account-local private data and shell access state after confirmation. No new dependencies.

Timezone uses the existing typed admin settings engine. UI uses installed starter components and semantic theme tokens, mobile-first, with input, expenses, summary and category views. Replace obsolete example notes UI/routes and branding, preserving starter auth/admin behavior except permanently disabled public signup.

## Sequence and ownership

1. Implement domain contract/server, schema migration, settings declaration and protected routes; prove split totals, idempotency, shared access and stale-version behavior with focused workerd tests.
2. Implement client persistence/queue and cached shell service worker; prove account isolation, retry behavior and retained failures with a runnable focused check.
3. Integrate Db delegates/realtime and Shell auth/logout lifecycle. Implement mobile-first pages and navigation against the fixed API contract.
4. Run typecheck, affected workerd tests and production build once integrated; launch real app and exercise entry, shared changes, conflicts and offline/reconnect. Fix failures narrowly.
5. Review custom UI composition/accessibility and acceptance criteria; document only observed verification and any genuine environment limitation.

## Failure cases

- Wrong split sum, invalid calendar date or unsafe integer must reject without partial data.
- Replaying an operation must not duplicate or resurrect an expense.
- Stale edit/delete must not replace newer changes.
- Offline queue must survive reload but must not cross accounts.
- Session expiry/network errors must not discard pending data.
- Archived categories must remain in history and accept pending submissions.

## Observed verification

- `bun run check`: passed.
- `bun run build`: production client and Worker builds passed.
- Focused workerd suite: 50 tests passed across expenses, realtime, auth, users, settings routes, site and area guards.
- Native browser checks: IndexedDB reopen/idempotent retry, account isolation, expired-session retention, independent failures and logout cancellation/failure/confirmed discard passed; UI amount/split/date/timezone/aggregate checks passed.
- Production browser: stopped the local server, loaded the cached application, created an offline expense, reloaded with server still stopped, then restarted the server. The queue drained and the server contained exactly one matching expense.
- Two live browser tabs: a write in the first appeared in the second without refresh. Desktop and 390px mobile surfaces inspected visually.
- Local verification created test accounts/expenses only in local Wrangler state; nothing deployed.
