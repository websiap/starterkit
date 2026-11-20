# F7 Inventory

Goal: trading businesses track stock quantity and value with moving average cost; every sale posts its cost of goods sold; adjustments and valuation reports keep the inventory accounts honest.

Status: refined with the user on 2026-11-20 (decisions marked **(decided)**); not started. Needs F3 and F4 (done). [ADR 0004](../decisions/0004-stock-movements-and-cost-recomputation.md) (proposed) holds the engine's design; S0 measures the recompute limit and accepts it.

## Decisions

- **(decided)** One cost method: moving average, recomputed in `(date, seq)` order. FIFO, FEFO, and lot costing are out; ADR 0004 records them as "not now" without closing the door.
- **(decided)** One stock location. No warehouses or transfers; a later phase adds a `warehouse_id` with a default (a migration, not a rewrite).
- **(decided)** Negative stock is refused: a sale, a purchase return, a negative adjustment, or an edit or delete of a document that would make the quantity negative on its date or any later date fails with the item and date in the message, and nothing is written.
- **(decided)** Each item chooses its inventory account (`items.inventory_account_id`, default the system `inventory` account), so a manufacturer can keep raw materials and finished goods apart. AC-F7-01 holds per inventory account.
- **(decided)** Recompute of backdated changes is synchronous, in the same write, and bounded: a change at date D recomputes the item's later outbound movements and re-posts their cost entries, up to a limit measured in S0 (target: about one second, a constant in code, the measured figure written in ADR 0004). Above the limit the change is refused with the number of movements affected and the advice to adjust at today's date. No background job.
- **(decided)** Cost of goods sold is posted as its own entries, one source per sale (`source_type` `cogs`, `source_id` = the invoice or receipt id), so a recompute replaces only them and never touches the document's own journal. `SOURCE_NUMBER`, `sourceLink`, and `ACCOUNT_REFERENCES` learn the type. The debit goes to the item's cost-of-goods-sold account (`items.cogs_account_id`, default the system `cogs` account), the credit to the item's inventory account.
- **(decided)** Returns. A sales return (credit note line) goes into stock at the moving average cost on the credit note's date. A purchase return (vendor credit line) leaves stock at the value credited on the line, so it creates no gain or loss and the average adjusts. Credit and vendor credit lines are not linked to the line they return; the small gap between the original cost and the average at the return is a known, recorded choice (ADR 0004). A return can be upgraded to a linked one later.
- **(decided)** Each credit note and vendor credit line with an inventory item has a "kembalikan ke stok" checkbox (default on). Off, the line only changes income or the payable (a price reduction with no goods moving). One column on `credit_note_lines` and `vendor_credit_lines`.
- **(decided)** Opening stock is entered per item (quantity and value) on the opening balances screen, and the inventory account's opening amount in the opening journal is derived from the items; an inventory account has no plain row there, as receivable and payable have none. This keeps AC-F7-01 true from the first day.
- **(decided)** Adjustments: one form with lines (item, quantity change, value change). A decrease leaves at the average (its value is not editable); an increase enters at the current average by default and the value may be edited; kind `value` has a quantity of zero and changes only the value (a revaluation, never below zero). The counter account is chosen on the document, default `5-10200 Penyesuaian Persediaan`.
- **(decided)** Bill lines with inventory items cost the line after the line discount and the line's share of the document discount, before tax (input VAT stays a tax asset); rounding of the document does not enter the cost. Landed costs (freight, duties) are not allocated: the user books them as an expense, or raises an item's value with a `value` adjustment. Allocation rules go to PLAN.md "Later".
- **(decided)** Item rules: an item with movements, document lines, or opening stock cannot change kind or be deleted (the `USED` list). A used service or non-inventory item cannot become an inventory item (its old documents have no movements, so stock could go negative on old dates); the message tells the user to create a new item. The F2 import accepts the inventory kind but has no stock column.
- **(decided)** On a bill line with an inventory item the account is locked to the item's inventory account: the form shows it read-only and the server overwrites it (it does not refuse, so imports and old forms do not fail). Invoices keep the item's income account; the cost goes through the separate entries above.
- **(decided)** Production room. `stock_movements` are grouped by source (`source_type`, `source_id`, `source_line_id`). An inbound movement has `cost_basis`: `given` (bill, adjustment, opening, sales return) or `derived` (its cost is the total cost of the outbound movements of the same source, for production). The recompute works on a set of affected items, not one item. F7 fills only `given` and single-item sets; production adds `derived` and cross-item cascades without rewriting the engine.
- **(decided)** Running balance is stored: each movement keeps `qty_after` and `value_after` (the item's balance after it), rewritten by a recompute. The valuation at a date reads the last row at or before it. The `item_costs` cache of the outline is dropped. A test checks that the stored balances equal a fresh replay.
- **(decided)** Quantity is in thousandths. Outbound cost is `round(quantity × value / quantity on hand)` from totals, never from a rounded unit cost, and an outbound movement that empties the stock takes the exact remaining value, so no value is left on a zero quantity. The unit cost shown is the rounded average.
- **(decided)** Drafts (invoices, bills) move no stock, and neither do estimates. Stock moves when a document posts, changes with it, and goes when it is deleted, inside `posting(...)`.
- **(decided)** The lock date needs nothing new: a document dated on or before it is already refused, a recompute touches only dates at or after the changed one, and so never a locked period (AC-F7-04).
- **(decided)** Forms show "Tersedia: N" beside an inventory line (invoice, receipt, vendor credit, adjustment): the most that can be taken out at the document's date, the lowest balance from that date onward, not counting the document being edited. A warning appears before saving; the server still refuses. One light RPC, `inventoryAvailability(itemIds, date, excludeSource)`.
- **(decided)** Reports: **Valuasi persediaan** (per item at a date, grouped by inventory account, the total checked against the trial balance as F6 does), **Ringkasan stok** (opening, in, out, closing per item and period), **Mutasi barang** (one item's movements; the item drawer's **Stok** tab shows the same data). A low-stock card on the home. All print like the F6 reports. Gross profit per item (a cost column in sales by item) is not in F7: cost entries carry `source_line_id`, so it can be added without touching F6.

## Data (`inventory` plugin, `after: sales, purchases`)

- `inventory_0001_movements`: `stock_movements(id, item_id, date, seq, direction 'in'|'out', quantity, unit_cost, total_cost, cost_basis 'given'|'derived', qty_after, value_after, source_type, source_id, source_line_id)`, index `(item_id, date, seq)` and `(source_type, source_id)`.
- `inventory_0002_adjustments`: `inventory_adjustments(id, number, date, kind 'quantity'|'value', account_id, reason, memo, version, ...)`, `inventory_adjustment_lines(adjustment_id, line_no, item_id, quantity_change, value_change)`; sequence row for the number.
- A migration in `sales` and one in `purchases` add `restock` to the credit note and vendor credit lines (the plugins' own, prefixed names). The `inventory_account_id`, `cogs_account_id`, and `reorder_point` columns exist on `items` already.
- `source_type` values: `bill`, `invoice`, `receipt`, `credit_note`, `vendor_credit`, `adjustment`, `opening`; production adds its own.

## Screens

- **Barang → Barang & jasa**: the inventory kind becomes selectable; fields for the inventory and cost accounts and the reorder point; columns on hand, average cost, value; filter "stok menipis"; drawer tab **Stok**.
- **Barang → Penyesuaian stok**: list, form, drawer with entries.
- Opening balances: an inventory section per item.
- Sales and purchase forms: "Tersedia", the locked account on bill lines, the restock checkbox on credits.
- Reports and the home card as above.

## Steps

- [ ] S0 ADR 0004 accepted, with the benchmark in local workerd: recompute of one item with 500, 2,000, and 10,000 later outbound movements; the limit is the largest size done in about a second.
- [ ] S1 the engine, pure and tested: movements, moving average, recompute with backdated inserts, edits, and deletes, the negative stock guard as a function, rounding to zero stock.
- [ ] S2 the `inventory` plugin and `inventory_0001_movements`; the inventory kind selectable in items (accounts, reorder point, `USED`); opening stock on the opening balances screen.
- [ ] S3 purchases side: bills (locked account, cost basis) and vendor credits (restock checkbox, out at the credited value); tests that each inventory account equals its valuation.
- [ ] S4 sales side: invoices, receipts, credit notes (restock checkbox, in at the average); separate cost entries; the guard across later-dated sales; `inventoryAvailability` and "Tersedia"; `SOURCE_NUMBER`, `sourceLink`, `ACCOUNT_REFERENCES`, `USED`, and the palette search learn the new types.
- [ ] S5 adjustments (`inventory_0002_adjustments`), list, form, drawer.
- [ ] S6 reports, the item **Stok** tab, the low-stock card.
- [ ] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F7-01 For each inventory account, the balance at any date equals the valuation report total of the items using it.
- AC-F7-02 Inserting a purchase dated before existing sales recomputes those sales' cost so that AC-F7-01 still holds.
- AC-F7-03 A sale (or any change) that would make stock negative on any date is refused with nothing written.
- AC-F7-04 A document dated on or before the lock date is refused before it touches stock, and a recompute never changes an entry on or before the lock date.
- AC-F7-05 The stored `qty_after` and `value_after` of every movement equal a fresh replay of the item's movements.
- AC-F7-06 A recompute that would pass the limit is refused with the count and nothing written.

## Log

- 2026-11-20: Refined with the user (grill-me interview: cost method, location, negative stock, accounts per item, recompute, cost entries, returns, opening stock, adjustments, landed costs, item rules, production room, stored balances, forms, reports, steps). ADR 0004 drafted as proposed; no code yet.
