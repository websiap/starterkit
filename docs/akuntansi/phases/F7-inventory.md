# F7 Inventory

Goal: trading businesses track stock quantity and value with average cost; every sale posts its cost of goods sold; adjustments and valuation reports keep the inventory account honest.

Status: outline. Refine with the user before starting, and write ADR 0004 (cost recomputation) first. Needs F3 and F4. ADR 0004 must leave room for the production phase planned after F7 (PLAN.md, "Later"): production orders add movements out of materials and into finished goods in one write.

## Data (`inventory` plugin)

- `inventory_0001_movements`: `stock_movements(id, item_id, date, seq, direction 'in'|'out', quantity, unit_cost, total_cost, source_type, source_id, source_line_id)`, index `(item_id, date, seq)`; `item_costs(item_id, as_of_date, quantity, total_cost)` optional cache.
- `inventory_0002_adjustments`: `inventory_adjustments(id, number, date, kind 'quantity'|'value', account_id (default Penyesuaian Persediaan), reason, memo, version, ...)`, `inventory_adjustment_lines(item_id, quantity_change, value_change)`.

Items of kind `inventory` become available (F2 left the kind disabled).

## Rules

- Inbound movements: bills (lines with inventory items, cost = net line amount converted to base), opening stock (opening journal rows per item: quantity and value), positive adjustments, credit notes on sales (returns at the cost of the original sale).
- Outbound movements: invoices and sales receipts (at the moving average cost on that date), vendor credits on bills (returns at their bill cost), negative adjustments.
- Average cost: after each inbound movement, `avg = total value / total quantity` in date order (`date`, then `seq`). An outbound movement takes `quantity × avg`, rounded, from the value.
- Negative stock is refused: a sale or adjustment that would make the quantity on its date or any later date negative fails with the item and date in the message.
- Postings added to existing documents: invoice/receipt also debit COGS and credit Persediaan for each inventory line's cost; bill lines with inventory items debit Persediaan instead of an expense; adjustments post between Persediaan and the adjustment account.
- Backdated changes (ADR 0004 to decide): when a movement is added, changed, or removed at date D, the costs of the item's later outbound movements are recomputed and their COGS entries re-posted, inside the same write when the number of affected movements is small (limit to be measured, e.g. 2,000), otherwise refused with a message to adjust at today's date. Bigcapital does this in a background job; we keep it synchronous and bounded unless measurement says otherwise.

## Screens

- **Barang → Barang & jasa**: inventory columns (on hand, average cost, value), filter "stok menipis" (below reorder point); item drawer tab **Stok** (movements with running quantity and cost).
- **Barang → Penyesuaian stok**: list, form (lines: item, current quantity shown, new quantity or change, value change), drawer with entries.
- Sales and purchase forms show available quantity next to inventory items and warn before the save fails.
- Reports: **Valuasi persediaan** (quantity, average cost, value per item at a date; total equals the inventory account), **Ringkasan stok** (opening, in, out, closing per item and period), **Mutasi barang** (movements of one item).
- Home: low-stock card.

## Steps

- [ ] S0 ADR 0004 (backdated recompute) with a measured benchmark in local workerd.
- [ ] S1 movements and average cost engine (pure, tested with sequences including backdated inserts).
- [ ] S2 wire bills, invoices, receipts, credit notes, vendor credits, opening stock; tests that the inventory account equals the valuation total.
- [ ] S3 negative stock guard; tests across later-dated sales.
- [ ] S4 adjustments; UI.
- [ ] S5 reports, item stock tab, low-stock card.
- [ ] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F7-01 Inventory account balance = valuation report total at any date.
- AC-F7-02 Inserting a purchase dated before existing sales recomputes those sales' COGS so that AC-F7-01 still holds.
- AC-F7-03 A sale that would make stock negative on any date is refused with nothing written.

## Log
