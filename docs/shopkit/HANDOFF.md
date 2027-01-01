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
  `OrderList` (`cardLabel: 'Pilih semua di halaman ini'` on `select`), `ProductList`, `CustomerList`, `DiscountList`, `Inventory`
  (custom card so `Tambah` and `Setel` sit below SKU/Stok and respect `allowed('product.stock')`), `StockHistory`, `PoList`, and `EmailLog`.
  Replaced unconditional `truncate` / `whitespace-nowrap` with `sm:truncate` / `sm:whitespace-nowrap` and `break-words` so mobile cards wrap
  cleanly while desktop (`1280 px`) stays unchanged.
- Repaired hand-made tables `SalesReport.tsx` (`Breakdown`) and `DraftList.tsx` for 360 px by moving secondary columns under the primary cell
  below `sm`, tightening padding, and keeping `Nilai` / `Total` visible (`whitespace-nowrap`) without horizontal clipping.
- Added `## 0.5.1` release notes in `src/project/release-notes.md`.
- Verified in Chromium at `360×800` (touch emulation, light + dark on `OrderList`) and `1280×800` with invented rows, selection + bulk bar,
  empty tab, filtered-empty state, `SalesReport` (`Rp131.250.000`), and `DraftList` (4 drafts incl. `Belum ada ongkir`).

## Hand-made tables left as is

- `src/features/shopkit/admin/CombinationsPanel.tsx:24`: 4 columns inside `overflow-auto` (scrolls horizontally on mobile).
- `src/features/shopkit/admin/BalanceSettings.tsx:241`: 4 columns inside `overflow-x-auto` (scrolls horizontally on mobile).
- `PoPeriodReport.tsx:48,59` and `PoReport.tsx:90,99` already hide secondary columns on small screens via `WIDE`.

## Next

1. Review and release `shopkit/v0.5.1` when approved.
2. Try `0.4.0`/`0.5.0`/`0.5.1` on one real shop (real mailbox for balance/affiliate emails, real Duitku callback on a mixed order, real
   affiliate payout, and a real iPhone).
3. **PLAN.md, Phase 15, step 15j** (real Google/Meta/TikTok ids and live feed/sitemap checks) once the user gives accounts and an explicit
   go for a deploy.
4. Duitku's callback, on a deployed Worker (it cannot reach localhost). The keys are only in one computer's local database; enter them again
   in Pengaturan aplikasi after a deploy.
5. After Paket B, the user wants partner tiers. Other items to pick: Phase 11 (Import from Berdu), courier rates from a provider,
   Pre Order follow-ups (estimate on printed invoices/packing slips, DP). Still undecided from `websiap-nicostore`: a single-page adaptive
   product form, a generic Indonesian `docs` plugin, and an Indonesian `scripts/seed.ts`.

## Known, left as is

- Every order clears the storefront cache (stock may have changed), so a busy store rebuilds it often. Admin Home (`55` read at 5k orders)
  and unfiltered admin order list (`shopkit_0049_order_counts`) are indexed/counted; search (`?q=`) on order list still scans `haystack`.
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the pending report
  accepted.
- A manual sync to a new region version deletes and writes everything again (estimated 60,000 to 80,000 rows written, near the Free Plan's
  100,000 a day). `GET regions` (Pengaturan > Pengiriman and General) counts all regions: about 19,000 rows read per view.
- Admin pages still say digital products go "lewat email" while mail is off (`DigitalFields`, `ProductForm`, reseller approve dialog). Staff
  who fill in the shipping cost afterwards must tell the buyer themselves: no email exists for it.
- A store that saved its reseller form before 0.1.1 keeps the old intro, which promises an email (the release notes say so).
- Starter `NavItem` supports only one `path` prefix, so breadcrumb on `/admin/affiliate/*` stays `Admin > Home`.

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway; Duitku added 2026-12-13), physical products only (digital added
later), every staff admin has full access (until limited in Hak Akses, since 2026-12-13).

Region data (2026-12-12): the source is cahyadsn's data (github.com/cahyadsn/wilayah for names and github.com/cahyadsn/wilayah_kodepos for postal
codes, both MIT, Kepmendagri No 300.2.2-2138 Tahun 2025; checked: every village has a postal code, about 1.6 per kecamatan). Served by the
`usecase/wilayah` app, not bundled here. Shopkit never calls that API at checkout: it keeps a local copy at kecamatan level with postal codes
(about 7,800 regions), refreshed from the API by a sync button in admin; address search and per-kecamatan rates run on that copy, and orders
store full region names so code changes cannot break them.

## What exists

- Single plugin `src/features/shopkit/` (tables `shopkit_*`, migrations `shopkit_0001` to `shopkit_0058`, RPC methods `shopkit*`). Next
  migration number is `shopkit_0059`.
- **Paket A**: reviews (`review.ts`, `reviews.ts`, `site/reviews.tsx`), tracking (`tracking.ts`, `marketing.ts`, `site/tracking.ts`,
  `site/track.ts`, `site/purchase.ts`), Lacak (`tracking-link.ts`), Checkout Links (`checkout-link.ts`), sitemap/robots (`sitemap.ts`,
  `sitemap-copy.ts`), Google Merchant feed (`feed.ts`, `feeds.ts`).
- Rating & Review is off by default (Pengaturan > General, Fitur). So is the feed (Apps > Google Merchant); **its address holds a token, so
  never paste a real one in a log, a commit, or a report**. Price on the product page and in the feed come from one function (`offerOf`,
  `feed.ts`).
- **Lacak, which couriers are proved** (each courier's own site, opened 2026-12-27 with made-up number `CONTOH0012345678`, desktop and phone;
  no real resi tried, so no page with a real status was seen):
  - Number in address works: J&T, AnterAja, Pos Indonesia, TIKI (desktop only: returns 403 to headless browser used for phone check), Ninja,
    Lion Parcel, SPX, ID Express.
  - Only tracking page, number copied: JNE (form with Turnstile), SiCepat (ignores address), Wahana (captcha).
- **Tests**: `order.sample.ts` (`readyStore`, `BUYER`, `productInput`), `po.sample.ts` (`poShop`, `inMain`, `restored`, `dayOf`, `alarm`),
  `upgrade.test.ts` (`ADDED_IN_0_2_0`, `ADDED_AFTER_0_2_0`, TC-64). Keep adding post-0.2.0 migrations to `ADDED_AFTER_0_2_0`.

## Good to know

- Tracking (Apps > Pelacakan) does nothing until an id is filled in. Its tag libraries read more than they are told, so a page that shows or
  takes a buyer's data never says `tags: true` (SPEC "Pelacakan"). To check it in a browser without sending anything: download `fbevents.js`,
  `events.js` (and the `static/` files it asks for), and `gtag/js` once, answer every non-store request yourself, and start Chromium with
  `--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE localhost"` (requests made while a page closes are not intercepted).
- Throwaway store for browser checks: copy `git ls-files` and `node_modules` to a temp folder and run `dev` on a free port (or copy
  `.wrangler/state` and `.dev.vars` too, and delete the copy afterwards), or build + `wrangler dev -c dist/shopkit/wrangler.json --port <port> --persist-to <dir>`
  (restart `wrangler dev` after `bun run build` so hashed client assets match). Playwright's Chromium is in `~/.cache/ms-playwright` (macOS:
  `~/Library/Caches/ms-playwright`); install `playwright-core` in a temp folder and pass `executablePath`.
- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
- Product lists are cached in Durable Object memory (`cache.ts`); searches are not, and pages may be a minute old.
- Review writes change the stars on cached cards (`refreshStars` in `cache.ts`); a new place that shows cards must be in that list.
- Sitemap and feed have their own cache that orders do not clear: `NON_DISCOVERY_WRITES` in `cache.ts`. A new menu needs its group and place
  in `src/project/config.ts` too.
- **A new write that changes orders or stock outside a `write(...)` method (the alarm, `steps`) must call `invalidateStorefrontCache` itself:
  `afterWrite` does not run for it.**
- Dev server for this worktree: usually `bun run dev --port 5175 --strictPort`. Check `lsof -nP -iTCP:<port> -sTCP:LISTEN` and the process's
  cwd before a browser check. Local account `admin` / `Password123!@#`.
- `tests/backup-lock.test.ts` (from main) sometimes times out in a full `bun run test` under load and logs about 14 intentional "uncaught
  exception" stacks (it calls every shopkit RPC without arguments). Under load a few starter tests can time out at 5 s; rerun those files
  before suspecting a lock bug.
- Berdu trial store used for research: `berkah.berdu.pw` (dummy data listed at the end of `research/berdu-notes.md`). Import sample columns
  are written in SPEC.md ("Import and export"); sample files were downloaded to a session scratchpad only.
- `usecase/donations` uses `wilayah.id` through a cached Worker proxy (`src/features/donations/region.ts`); `wilayah.id` sends no CORS headers.
  The wilayah app (`usecase/wilayah`, release `wilayah/v0.1.0`) is meant to offer a compatible shape: export `/api/v1/export/districts.json`,
  version `/api/v1/version.json`, details in its `docs/wilayah/SPEC.md` ("Files"). Its search endpoint is rate limited; sync uses export only.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- ego-browser cannot resize the viewport; for mobile checks use Playwright's Chromium, installed outside the repository.
- Never seen in the browser: emails arriving, "Catat tindakan", paying a PO order online, bundle pages on a phone, a real iPhone.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
