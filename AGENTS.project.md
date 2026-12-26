# Project notes: Kioslink

Rules for agents working on `usecase/kioslink`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/kioslink/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/kioslink/SPEC.md`: what the app does.
4. `docs/kioslink/PLAN.md`: build order, step status, and the log.
5. `docs/kioslink/research/lynk-id.md`: what was observed in the reference product.

## Reference product

lynk.id. A lynk.id seller should feel at home: same menu order, block types, product form order, block menu, and buyer flow. Take behaviour only. Never copy its code, markup, styles, images, theme artwork, texts, name, or logo, and do not say or imply a link with it.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `creator` | (none; the admin) | The one seller who owns this installation. |
| `buyer` | Pembeli | Someone who orders; identified by email, no starter account. |
| `page` | Halaman | A tab of the storefront; the first one is Beranda. |
| `block` | Blok | One item on a page, in order. |
| `product` | Produk | Something sold; shown by a block of type `product`. |
| `order` | Pesanan | One purchase. |
| `voucher` | Voucher | A discount code. |
| `member area` | Area Pembeli | Where a buyer signs in with an email code and sees "Pembelian Saya". |
| `flash sale` | Flash Sale | A lower price on one product for a limited time (version 2, draft). |
| `addon` | Add-on | An optional extra sold with one product (version 2, draft). |
| `review` | Ulasan | A buyer's stars and text on a product they paid for (version 2, draft). |
| `tracking` | Pelacakan iklan | Meta Pixel and GA4, after consent; not the app's own Statistik (version 2, draft). |
| `import` | Impor Produk | Copying a seller's products from lynk.id (version 2, draft). |

## Project rules

- The project's code is one plugin, `src/features/kios/`: migrations `kios_000N_*`, `Db` methods `kios*`. It owns the Durable Object's `alarm` hook.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- Money is an integer number of rupiah. Times are stored as epoch milliseconds, shown in the store's time zone.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Only Duitku's answer to a status question marks an online payment paid; a callback or a redirect alone never does.
- Reuse from other branches means copying the approach and its tests, never importing across branches (sources in PLAN.md).
- Rewrite `docs/kioslink/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Worktree: `../websiap-starterkit-kioslink` on `usecase/kioslink`. The main checkout stays on `main`.
- Starter changes arrive through `bun run sync-main`; never edit a starter file except those `AGENTS.md` allows.
