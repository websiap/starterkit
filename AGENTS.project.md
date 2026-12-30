# Shopkit project notes

Read with `AGENTS.md`. Reading order: `docs/shopkit/HANDOFF.md`, `docs/shopkit/SPEC.md`, `docs/shopkit/PLAN.md`.
Research on the store this project follows: `docs/shopkit/research/berdu-notes.md`.

- One seller per Worker (`shopkit`, class `ShopkitDb`). Everything is one plugin, `src/features/shopkit/`:
  migrations `shopkit_*`, RPC methods `shopkit*`, tables `shopkit_*`.
- The admin follows Berdu (berdu.id): menu tree, labels, status names, field names, URL shapes, `{{ variable }}`
  names. Keep them when building; a user moving from Berdu must recognize every screen. The storefront has its own
  clean, mobile-first design and does not copy Berdu.
- Unofficial: never use Berdu's name or logo in the product, and copy no code, markup, styles, images, or long text.
- Staff are starter admins (`/admin`). Customers are Shopkit's own accounts with their own session cookie, under
  `/akun/*` (`/login` is the staff login).
- Money is integer rupiah, weights integer grams, times UTC shown in the store's time zone.
- Prices, stock, and weights are ordered rules ("first matching rule wins", "Apa Saja" matches any option), resolved
  by the pure functions in `pricing.ts`. Never compute a price in the browser that the server does not recompute.
- Every check guarding stock, coupon limits, or the kode unik and the write that depends on it run in one synchronous
  `write(...)`, with no `await` between them.
- Images in R2 (`FILES`), following `usecase/event`'s `media.ts`.
- Paket A's names (SPEC, "Paket A"): a rating with its text is `review` in code and "Ulasan" on screen (the feature is
  "Rating & Review"); `tracking` is ad pixels ("Pelacakan"), `trackingLink` is a courier's page for a resi ("Lacak"); `feed` is the
  product catalog for Google Merchant.
- Paket B's names (SPEC, "Paket B", planned): `turnover` is a customer's net purchases per order; `net` is goods after discounts, without
  shipping; `points` "Poin", `reward` "Hadiah", `redemption` "Penukaran"; `balance` "Saldo"; `affiliate` "Afiliasi", `commission` "Komisi",
  `payout` "Pencairan"; pending is "Tertunda". `total` is an order's full value and `dueOf` "Sisa bayar", the money still asked for. Only
  `ledger.ts` writes a ledger, and `settleOrder` follows every change of an order.
