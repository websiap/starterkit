# Shopkit handoff

## Where the work stands (2027-01-01)

Branch `usecase/shopkit`. Released: `shopkit/v0.1.0` (`cc30da1d86`), `shopkit/v0.1.1` (`1a49621359`), `shopkit/v0.2.0` (`7d02cbc37b`),
`shopkit/v0.3.0` (`72a12eeb5f`), `shopkit/v0.3.1` (`5e1c7e5d39`), `shopkit/v0.4.0` (`771b6b0c31`), and `shopkit/v0.5.0` (Paket B Stage 3:
Program Afiliasi, migrations `shopkit_0055`–`shopkit_0058`). **`shopkit_0058_affiliate_payouts` and everything before it are released —
never edit them.**
Phases 0 to 10, 12, 14 (PO List), step 13 (Pre Order, paid in full), Phase 15 steps 15a to 15i (Paket A), and Phase 16 (Paket B Stages 1–3)
of [PLAN.md](PLAN.md) are done and released; Phase 11 (Import from Berdu) is put off by the user.

**Prepared locally for `0.5.1` (no new migrations):**
- Merged starter `main` through `8486c30469` (Stage 1 `feat/ui-forms` and Stage 2 `feat/ui-tables`: `DataTable` opt-in `mobileCards`,
  `NativeSelect`, `FileUpload`, `StatusBadge`, `info` badge tone, 44 px coarse touch targets, stronger `--input` borders, 360 px empty/error
  wrapping, and 404 active nav fix; see [docs/ui/HANDOFF.md](../ui/HANDOFF.md)).
- Enabled `mobileCards` on all 8 wide admin `DataTable` lists in `src/features/shopkit/admin/`:
  `OrderList` (with `cardLabel: 'Pilih semua di halaman ini'` on `select`), `ProductList`, `CustomerList`, `DiscountList`,
  `Inventory` (custom card so `Tambah` and `Setel` sit below SKU/Stok and respect `allowed('product.stock')`), `StockHistory`, `PoList`, and
  `EmailLog`. Replaced unconditional `truncate` / `whitespace-nowrap` with `sm:truncate` / `sm:whitespace-nowrap` so mobile cards wrap
  cleanly while desktop (`1280 px`) stays unchanged.
- Added `src/features/shopkit/mobile-cards.test.ts` (4 tests covering `mobileCards` opt-in, `OrderList` `cardLabel`, `Inventory`
  `product.stock` parity, and responsive wrapping classes).
- Added `## 0.5.1` release notes in `src/project/release-notes.md`.
- Verified in Chromium at `360×800` (touch emulation, light + dark on `OrderList`) and `1280×800`, with 6–7 invented rows per table,
  selection + bulk action bar, empty tab, and filtered-empty state: `0` horizontal overflows on all 8 tables, `0` console/page errors.
  Also checked `Brand` (new `FileUpload` cards), `Users` (cards + `Aktif` badge), `Settings` (switches/borders), `General`, `DraftList`,
  and `SalesReport`.

## Hand-made tables not converted in `0.5.1`

- `src/features/shopkit/admin/SalesReport.tsx:153` (`Breakdown`): `overflow-hidden` clips the rightmost `Nilai` column at 360 px and
  squeezes product names to 1 word per line.
- `src/features/shopkit/admin/DraftList.tsx:25`: 4 visible columns (`Draft`, `Pembeli`, `Barang`, `Total`) inside `overflow-hidden` (likely
  tight at 360 px when drafts exist; empty state checked cleanly).
- `src/features/shopkit/admin/CombinationsPanel.tsx:24`: 4 columns inside `overflow-auto` (scrolls horizontally on mobile).
- `src/features/shopkit/admin/BalanceSettings.tsx:241`: 4 columns inside `overflow-x-auto` (scrolls horizontally on mobile).
- `PoPeriodReport.tsx:48,59` and `PoReport.tsx:90,99` already hide secondary columns on small screens via `WIDE`.

## Next

1. Review and release `shopkit/v0.5.1` when approved.
2. Try `0.4.0`/`0.5.0`/`0.5.1` on one real shop (real mailbox for balance/affiliate emails, real Duitku callback on a mixed order, real
   affiliate payout, and a real iPhone).
3. Consider converting `SalesReport.tsx` (`Breakdown`) and `DraftList.tsx` to responsive cards or `overflow-x-auto` in a follow-up.
4. **PLAN.md, Phase 15, step 15j** (real Google/Meta/TikTok ids and live feed/sitemap checks) once the user gives accounts and an explicit
   go for a deploy.
5. After Paket B, the user wants partner tiers. Other items to pick: Phase 11 (Import from Berdu), courier rates from a provider,
   Pre Order follow-ups (estimate on printed invoices/packing slips, DP).

## Known, left as is

- Every order clears the storefront cache (stock may have changed). Admin Home (`55` read at 5k orders) and unfiltered admin order list
  (`shopkit_0049_order_counts`) are indexed/counted; search (`?q=`) on order list still scans `haystack`.
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the pending report
  accepted.
- A manual sync to a new region version deletes and writes everything again (~60k–80k rows written). `GET regions` counts all regions
  (~19k rows read per view).
- Admin pages still say digital products go "lewat email" while mail is off (`DigitalFields`, `ProductForm`, reseller approve dialog).
- Starter `NavItem` supports only one `path` prefix, so breadcrumb on `/admin/affiliate/*` stays `Admin > Home`.

## Good to know

- Single plugin `src/features/shopkit/` (migrations `shopkit_0001` to `shopkit_0058`, RPC methods `shopkit*`). Next migration number is
  `shopkit_0059`.
- `tests/backup-lock.test.ts` sometimes logs intentional "uncaught exception" stacks (calls every shopkit RPC without arguments). Under
  load, run `bun run test --maxWorkers=2`.
- Rating & Review and Google Merchant feed are off by default; never paste a real feed token in logs, commits, or reports.
- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
- A new write changing orders or stock outside a `write(...)` method (alarm, `steps`) must call `invalidateStorefrontCache` itself.
- Local account `admin` / `Password123!@#`. Build + `wrangler dev -c dist/shopkit/wrangler.json --port <port> --persist-to <dir>` lets you
  test with isolated data without touching `.wrangler/state`; restart `wrangler dev` after `bun run build` so hashed client assets match.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
