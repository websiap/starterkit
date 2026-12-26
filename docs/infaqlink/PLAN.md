# InfaqLink implementation plan

Design: [SPEC.md](SPEC.md). Source reference: `rewrite/waku@d8d36ab`.

1. Create branch from starter main; preserve unrelated untracked content. Done.
2. Port backend feature contracts, SQL queries, payment transitions, provider integration, settings and brand validation. Integrated named migrations, starter users/crypto and typed Durable Object RPC; alarms/WebSockets/import retained. Done.
3. Port public gate, material links and status screens to React Router, existing primitives and source drawer/pagination. Added Hono bootstrap/client shell and retained public URLs. Done.
4. Port admin views to React Query and starter routes/shell. Filters, reports, CSV/print, audit, vouchers, material CRUD, settings and transaction actions retained; accounts use starter `/admin/users`. Done.
5. Adapt importer and site deploy tooling to `dist/infaqlink/wrangler.json`, `InfaqlinkDb`, hex settings key and auth pepper. Updated identifiers/documentation without copying source secrets or local data. Done.
6. Integrate and verify local behavior, fixing observed failures. Done; external limits below.

Implementation layout: one plugin, `src/features/infaqlink/`: domain modules `*.ts`, RPC methods in `plugin.ts`, public React in `site/` (`components/`, `hooks/`, `lib/`, `infaq.tsx`, and its own document `page.tsx`), admin in `admin/`, plus thin routes in `routes/`. Shared pure filter/CSV/period/format helpers have one implementation. No Waku runtime or mirrored service class.

## Observed verification

- `bun run check`: passed after adding Bun tooling types and replacing unsupported `cloudflare:test.fetchMock` with isolated Vitest fetch spies.
- Targeted workerd checks: `infaqlink`, payments, reports, settings, brand, gateway, authz, areas, site and migrations: 83 passed, one initial-screen assertion failed. Corrected the test to request `/setup` before first admin; `tests/site.test.ts` rerun passed all 7. The other nine files passed on the integrated run.
- `bun run test:tools`: 21 passed. Public-client assert check and admin filter/CSV/format assert check passed. No full unrelated starter suite run.
- `bun run build`: passed, including client bundles and `dist/infaqlink/index.js`/Wrangler config.
- Browser desktop/mobile: public gate and custom amount selector, method dialog, honest unconfigured-provider error, material creation, shortlink, copy/share/skip to the exact encoded destination URL, voucher creation/redemption, verified paid status, admin dashboard/transaction list/detail/CSV download, reports, brand save reflected publicly, and audit entry. Unknown order with forged `resultCode=00` stayed not found. Screenshots inspected for gate, admin, status, and 390px mobile gate.
- Found a retained server loading node intercepting admin clicks; explicitly cleared the bootstrap children before React mount. Browser reload and voucher creation proved the fix.
- Throwaway legacy SQLite dump converted with matching totals and uploaded through the authenticated CLI to local workerd. Actual WebSocket upgrade returned verified `paid` voucher status. Site deploy dry-run used the built Vite config and correct DB/secret bindings without network.

## Limits and local state

No production deployment or real Duitku settlement attempted. Protocol checks use isolated test spies, never application fallbacks. Local browser testing created admin `infaq-check`, a material, voucher, voucher transaction, imported material and a changed tagline in the new InfaqLink local database only. Source repository/data/secrets remain untouched. Browser control returned to user; restoring its original `http://localhost:5173/admin` failed because that server was unavailable.

## Progress log

- 2026-12-27: 0.1.1 prepared, not tagged: open redirect, archived materials, neutral brand defaults, limits, voucher message (rules in SPEC, "Rules since 0.1.1"). A database made with the 0.1.0 code was opened with the new code in a browser. No call to a real Duitku.
