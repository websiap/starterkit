# 0004: Stock movements with moving average cost, recomputed in the same write

Date: 2026-11-20. Status: proposed (S0 of F7 measures the limit in section 5 and accepts it).

## Context

A trading business needs the quantity and value of each item, and the cost of goods sold on every sale. With moving average cost, the cost of a sale depends on every purchase before it, so a purchase entered late (dated before sales already posted) changes the cost of those sales, and the inventory account must still equal the valuation. Bigcapital recomputes in a background job. Our rule (ADR 0002) is that documents are editable and the ledger is always consistent with them, so a job that lags would leave the books wrong for a while.

A production phase (PLAN.md, "Later") will add movements out of materials and into finished goods in one write, where the finished goods' cost is the cost of the materials that left.

## Decision

1. **One method: moving average.** After each inbound movement, `average = value on hand / quantity on hand`. Movements are taken by date, then inbound before outbound on the same date, then `seq` (order of entry; a source keeps its `seq` when edited, and takes a new one only when its date changes). FIFO, FEFO, and lot costing are not now; nothing here closes the door, but they would be a new cost basis and a new recompute.
2. **Movements.** `stock_movements` holds one row per movement: item, date, `seq`, direction, quantity (thousandths), `total_cost` and `unit_cost` (base currency), `cost_basis`, the stored balance after it (`qty_after`, `value_after`), and its source (`source_type`, `source_id`, `source_line_id`). One location. A source owns its movements: editing or deleting the document replaces or deletes them.
3. **Cost of an outbound movement at the average** is `round(quantity × value on hand / quantity on hand)`, from totals, never from a rounded unit cost; a movement that empties the stock takes the exact remaining value. A purchase return (vendor credit) is the exception: it leaves at the value credited on the line, and the average adjusts; if it empties the stock it takes the exact remaining value and the difference from the credited value is posted to the inventory adjustment account.
4. **Cost basis.** `given`: the cost comes with the movement and a recompute keeps it (bill, opening stock, an adjustment increase with an edited value, a purchase return). `average`: the cost is the running average at the movement's place and a recompute gives it a new one (sales, adjustment decreases, adjustment increases at the default value, sales returns). `derived`: inbound, the cost is the total cost of the outbound movements of the same source (production). F7 writes `given` and `average`.
5. **Recompute, synchronous and bounded.** A change at date D (a movement added, changed, or removed) replays the affected items' movements from D: each later `average` movement gets its cost from the new running average, and the entries that carry it are re-posted (the cost entries of section 6 and the journal of an adjustment). It runs in the same write as the change, inside `posting(...)`, over a set of affected items (the items of the change in F7; production will cascade through the finished goods). If the number of movements to replay, counted across all items of the change, passes `RECOMPUTE_LIMIT`, the change is refused with the count and a message to adjust at today's date. `RECOMPUTE_LIMIT` is a constant in code; S0 measures one item with 500, 2,000, and 10,000 later outbound movements in local workerd and sets it to the largest size done in about a second. Measured figures: _to be filled in S0._
6. **Cost of goods sold is posted as its own entries**, one source per document: `cogs_invoice` and `cogs_receipt` (Dr the item's cost-of-goods-sold account, Cr the item's inventory account) and `cogs_credit_note` for sales returns (the reverse). The `source_id` is the document's id; the type names the table, so an invoice and a receipt with the same id never share a source. The document's journal is not touched by a recompute, so it needs no unposting and no lock-date check of its own.
7. **Negative stock is refused**: any change (a sale, a purchase return, a negative adjustment, an edit or delete of a bill that already sold) that would make the quantity, or the value on hand, negative on its date or any later date fails with the item and date, before anything is written.
8. **Lock date.** A document dated on or before the lock date is already refused. A recompute replays only dates at or after the changed date, which is after the lock date, so it never changes an entry in a locked period.
9. **Returns.** Credit note and vendor credit lines are not linked to the document line they return. A sales return enters at the average on the credit note's date (and follows it on a recompute), not at the original sale's cost; the gap is small and accepted. A "kembalikan ke stok" flag on each line lets a price reduction move no goods; on a vendor credit such a line credits the item's cost-of-goods-sold account, never the inventory account.
10. **Accounts.** An item names its inventory account (default the system `inventory` account) and its cost-of-goods-sold account (default the system `cogs`). The inventory account is locked once the item has movements; a new cost-of-goods-sold account applies to every cost entry posted from then on. Only the engine posts to accounts of type `inventory`: journals, expenses, bank transactions, document lines without an inventory item, and the plain opening balance rows refuse them. A bill or vendor credit credits the document discount's share of inventory lines to the inventory account, so the account carries the same cost as the movements. The balance of each inventory account equals the valuation of the items using it, at any date (AC-F7-01), and a test checks the stored balances against a replay (AC-F7-05).

## Alternatives considered

- **Background recompute (Bigcapital).** Handles any size, but the valuation and the ledger disagree until the job ends, and a failed job leaves them apart. Rejected; the bound is the price of consistency.
- **Refuse any change dated before an item's latest sale.** Simple, but blocks the common case of a supplier bill entered late. Rejected.
- **Cost entries inside the invoice's journal.** One source fewer, but each recompute would re-post whole invoices and check their lock dates. Rejected for the separate `cogs_*` sources.
- **A cache table `item_costs`.** Replaced by the balance stored on each movement, which the recompute already rewrites.
- **Allow negative stock.** The average is undefined when the quantity is zero or below, and AC-F7-01 cannot hold. Rejected.
- **Freeze a sales return's or an adjustment decrease's cost at entry.** Simpler, but a backdated purchase would leave them at a stale average while the sales around them move. Rejected for the `average` basis.
- **Same-day order by entry only.** A sale entered before the same day's purchase would be refused as negative stock. Rejected for inbound first.

## Consequences

- Every document that moves stock (bill, vendor credit, invoice, receipt, credit note, adjustment, opening stock) writes through one engine and one `posting(...)`; nothing else writes `stock_movements` or posts to an inventory account.
- The bill and vendor credit postings change for inventory lines (discount share on the inventory account); other lines post as before.
- A purchase dated far back on an item with a long history can be refused. The message names the count; the user adjusts at today's date.
- Production adds `derived` inbound movements and a cascade over the affected item set without changing the table or the engine's shape.
- Landed costs are not allocated; users raise an item's value with a `value` adjustment or book the cost as an expense.
