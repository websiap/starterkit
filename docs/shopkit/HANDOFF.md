# Shopkit handoff

## Where the work stands (2026-12-31)

Branch `usecase/shopkit` (this worktree: `/Users/fadlee/Projects/websiap-starterkit-shopkit`). Released: `shopkit/v0.1.0` (`cc30da1d86`),
`shopkit/v0.1.1` (`1a49621359`), and `shopkit/v0.2.0` (`7d02cbc37b`, Paket A + starter up to `38c03d5139`). Phases 0 to 10, 12, 14 (PO List),
step 13 (Pre Order, paid in full), and Phase 15 steps 15a to 15i (Paket A) of [PLAN.md](PLAN.md) are done; Phase 11 (Import from Berdu) is
put off by the user.

**Current goal: Paket B (Phase 16, approved 2026-12-31).** Step **16a** (turnover base and `settleOrder` one door) is built and committed
locally (not pushed yet): `turnover.ts`, `settle.ts`, migration `shopkit_0043_turnover`, hidden settings `shopkit.arrivalDays` and
`shopkit.waitDays`, `settleOrder` wired at all payment/shipping/refund/online/order/expiry/draft sites, `deleteCustomer` clearing
`shopkit_turnover.customer_id`, `upgrade.test.ts` updated with TC-64 (`0.2.0` -> `0.2.0 + 0043`), and `turnover.test.ts` (TC-31, TC-32, TC-33).
No UI, points, balance, or affiliate code exists yet (16b+ not started). Uncommitted: none once this commit lands.

Last run (2026-12-31):
- `bun run check`: pass
- `bun run init-project --check`: pass (no starter files edited)
- `bun run test --maxWorkers=2`: **145 files passed, 1,185 passed, 8 skipped, 0 failed** (135 s)
- TC-31 mutation checks: removing `settleOrder` from `paymentAction` (failed step 2), `shippingAction` (step 3), `applyTransaction` (step 1),
  or `requestRefund` (step 4) each failed TC-31 immediately; all four were restored before the full run.

Not checked in this session (same as before for Paket A): real ids at Meta/TikTok/Google (15j); Google/Meta/TikTok reading the feed; feed CPU
on Cloudflare; Google reading product structured data; real email delivery and resi; browser checks on 16a (no UI changes).

## Next

1. **Paket B, PLAN.md Phase 16, step 16b** (Points: `ledger.ts`, `points.ts`, migration `shopkit_0044_points`, alarm closing and jobs).
   Read SPEC.md "Paket B" Stage 1 and [phases/F16-paket-b.md](phases/F16-paket-b.md) ("16b. Points"). First action: design and write the
   points tests (TC-34 to TC-38, TC-42, and extend TC-31 for points) before implementing. Note: `shopkitOrderShippingAction` and
   `shopkitRequestRefund` in `plugin.ts` are not wrapped in `rescheduled` yet; 16b must wrap them.
2. **PLAN.md, Phase 15, step 15j** (proof outside the tests), once the user provides accounts and deploy approval.
3. Berdu's trial store is deleted around 2027-01-01.
4. Installer page (`docs/installer/content/shopkit.md`, another branch) and `src/project/installer.json` still need updates for 0.1.1/0.2.0.
5. Duitku callback on a deployed Worker; partner tiers after Paket B; Phase 11 and other "Later" items in PLAN.md.

## What exists

- Single plugin `src/features/shopkit/` (tables `shopkit_*`, migrations `shopkit_0001` to `shopkit_0043`, RPC methods `shopkit*`).
- **Paket B (16a)**: `turnover.ts` (pure `netOf`, `arrivedDay`, `readyAt`), `settle.ts` (`settleOrder`, `recount`), `turnover.test.ts`
  (TC-31, TC-32, TC-33), `shopkit_0043_turnover` (no backfill; partial index `WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL`), hidden
  settings `shopkit.arrivalDays` (3–60, default 14) and `shopkit.waitDays` (0–60, default 7). `settleOrder` returns a boolean indicating whether
  it wrote; `recount(sql, { afterId, limit, fromDay }, now)` returns `{ lastId, count, done }`.
- **Paket A**: reviews (`review.ts`, `reviews.ts`, `site/reviews.tsx`), tracking (`tracking.ts`, `marketing.ts`, `site/tracking.ts`,
  `site/track.ts`, `site/purchase.ts`), Lacak (`tracking-link.ts`), Checkout Links (`checkout-link.ts`), sitemap/robots (`sitemap.ts`,
  `sitemap-copy.ts`), Google Merchant feed (`feed.ts`, `feeds.ts`).
- **Tests**: `order.sample.ts` (`readyStore`, `BUYER`, `productInput`), `po.sample.ts` (`poShop`, `inMain`, `restored`, `dayOf`, `alarm`),
  `upgrade.test.ts` (`ADDED_IN_0_2_0`, `ADDED_AFTER_0_2_0`, TC-64).

## Good to know

- Run full tests with `bun run test --maxWorkers=2` (never `bun test`; default workers can overload an 8-core machine).
- `tests/backup-lock.test.ts` sometimes times out under load and logs ~14 intentional "uncaught exception" stacks when calling RPCs with no args.
- Do not push, tag, release, or deploy without explicit user request.
- Known, left as is (user has not decided): an order with status **Refund Ditolak** cannot be packed or sent (`shippingAction` allows
  `paid` and `cod` only). Other known items: every order clears storefront cache; two simultaneous Bayar Sekarang clicks can open two Duitku
  pages; manual region sync rewrites ~60–80k rows; admin digital-product copy mentions email while mail is off.
- Throwaway browser checks: copy `git ls-files` and `node_modules` to a temp dir and run `dev` on a free port (default local account `admin` /
  `Password123!@#`; never commit or print `.dev.vars` or reset `.wrangler/state`).
- Dev server ports: typically 5175 (check `lsof -nP -iTCP:<port> -sTCP:LISTEN` before browser checks).
- Every new `/api/admin/shopkit` route needs a rule in `permissions.ts`. New writes that do not touch storefront/discovery caches belong in
  `NON_STOREFRONT_WRITES` / `NON_DISCOVERY_WRITES` in `cache.ts`.
- Tracking tag libraries never run on pages with buyer data (`tags: true` opt-in in `storePage`); Checkout uses `/checkout/pelacakan`.
- Local `upgrade.test.ts`: keep adding post-0.2.0 migrations to `ADDED_AFTER_0_2_0` so the 0.1.1 -> 0.2.0 and 0.2.0 -> latest tests stay valid.
