# 0004: Stock movements with moving average cost, recomputed in the same write

Date: 2026-11-20. Status: proposed (S0 of F7 measures the limit in section 5 and accepts it).

## Context

A trading business needs the quantity and value of each item, and the cost of goods sold on every sale. With moving average cost, the cost of a sale depends on every purchase before it, so a purchase entered late (dated before sales already posted) changes the cost of those sales, and the inventory account must still equal the valuation. Bigcapital recomputes in a background job. Our rule (ADR 0002) is that documents are editable and the ledger is always consistent with them, so a job that lags would leave the books wrong for a while.

A production phase (PLAN.md, "Later") will add movements out of materials and into finished goods in one write, where the finished goods' cost is the cost of the materials that left.

## Decision

1. **One method: moving average.** After each inbound movement, `average = value on hand / quantity on hand`, in `(date, seq)` order. FIFO, FEFO, and lot costing are not now; nothing here closes the door, but they would be a new cost basis and a new recompute.
2. **Movements.** `stock_movements` holds one row per movement: item, date, `seq` (order within a date), direction, quantity (thousandths), `total_cost` and `unit_cost` (base currency), `cost_basis`, the stored balance after it (`qty_after`, `value_after`), and its source (`source_type`, `source_id`, `source_line_id`). One location. A source owns its movements: editing or deleting the document replaces or deletes them.
3. **Cost of an outbound movement** is `round(quantity × value on hand / quantity on hand)`, from totals, never from a rounded unit cost; a movement that empties the stock takes the exact remaining value. A purchase return (vendor credit) is the exception: it leaves at the value credited on the line, and the average adjusts.
4. **Inbound cost basis.** `given`: the cost comes with the movement (bill, adjustment, opening stock, sales return at the average on its date). `derived`: the cost is the total cost of the outbound movements of the same source (production). F7 writes only `given`.
5. **Recompute, synchronous and bounded.** A change at date D (a movement added, changed, or removed) replays the item's movements from D: each later outbound movement gets its cost from the new running average, and its cost entries are re-posted (the ledger entries of source type `cogs`; see 6). It runs in the same write as the change, inside `posting(...)`, over a set of affected items (one item in F7; production will cascade through the finished goods). If the number of later movements to replay passes `RECOMPUTE_LIMIT`, the change is refused with the count and a message to adjust at today's date. `RECOMPUTE_LIMIT` is a constant in code; S0 measures one item with 500, 2,000, and 10,000 later outbound movements in local workerd and sets it to the largest size done in about a second. Measured figures: _to be filled in S0._
6. **Cost of goods sold is posted as its own entries**, one source per sale (`source_type` `cogs`, `source_id` the invoice or receipt): Dr the item's cost-of-goods-sold account, Cr the item's inventory account. The document's journal is not touched by a recompute, so it needs no unposting and no lock-date check of its own.
7. **Negative stock is refused**: any change (a sale, a purchase return, a negative adjustment, an edit or delete of a bill that already sold) that would make the quantity negative on its date or any later date fails with the item and date, before anything is written.
8. **Lock date.** A document dated on or before the lock date is already refused. A recompute replays only dates at or after the changed date, which is after the lock date, so it never changes an entry in a locked period.
9. **Returns.** Credit note and vendor credit lines are not linked to the document line they return. A sales return enters at the average on the credit note's date, not at the original sale's cost; the gap is small and accepted. A "kembalikan ke stok" flag on each line lets a price reduction move no goods.
10. **Accounts.** An item names its inventory account (default the system `inventory` account) and its cost-of-goods-sold account (default the system `cogs`). The balance of each inventory account equals the valuation of the items using it, at any date (AC-F7-01), and a test checks the stored balances against a replay (AC-F7-05).

## Alternatives considered

- **Background recompute (Bigcapital).** Handles any size, but the valuation and the ledger disagree until the job ends, and a failed job leaves them apart. Rejected; the bound is the price of consistency.
- **Refuse any change dated before an item's latest sale.** Simple, but blocks the common case of a supplier bill entered late. Rejected.
- **Cost entries inside the invoice's journal.** One source fewer, but each recompute would re-post whole invoices and check their lock dates. Rejected for the separate `cogs` source.
- **A cache table `item_costs`.** Replaced by the balance stored on each movement, which the recompute already rewrites.
- **Allow negative stock.** The average is undefined when the quantity is zero or below, and AC-F7-01 cannot hold. Rejected.

## Consequences

- Every document that moves stock (bill, vendor credit, invoice, receipt, credit note, adjustment, opening stock) writes through one engine and one `posting(...)`; nothing else writes `stock_movements`.
- A purchase dated far back on an item with a long history can be refused. The message names the count; the user adjusts at today's date.
- Production adds `derived` inbound movements and a cascade over the affected item set without changing the table or the engine's shape.
- Landed costs are not allocated; users raise an item's value with a `value` adjustment or book the cost as an expense.
