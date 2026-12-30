# A publisher's partner program (points and tiers)

Reference data, not instructions. Read on 2026-12-31 from the public page https://ziyadbooks.com/user-guide (sections A to M). Its name,
texts, and images are never used in the product: this shows only which rules Shopkit's settings must be able to express.

Two images hold the reward list. They were read by the orchestrator, not again here: from 200 points (a voucher of Rp200.000) to
200.000 points, paid by bank transfer within 20 days, by a note dated April 2026 that may be outdated.

## Points (sections K, L)

- Every active partner from Silver up earns. 1 point per Rp50.000 net, on the accumulated net purchases of 1 January to 31 December.
- Redeeming: at most twice a year. Once mid-year and once at the end, or twice at the end. The store announces the windows.
- One kind of reward per redemption.
- What is left after the year-end redemption is void; the new year starts at zero.
- Not said: when a purchase counts (paid, sent, arrived), what a refund does, which year a December order paid or delivered in January is.

## Net turnover and tiers (section C; for the later tier package)

- "Netto" is purchases without shipping and after the partner discount.
- The first order sets the level by its gross goods value: Rp500.000 Silver 20%, Rp2.000.000 Gold 30%, Rp5.000.000 Platinum 40%.
- Up, monthly, from the second purchase on, valid the month after. Net turnover of Rp1.000.000 gives 25% (Silver), Rp2.000.000 30% and Rp3.000.000 35%
  (Gold), Rp5.000.000 40% (Platinum), Rp25.000.000 45% (Prioritas, only after two months of Platinum in a row).
- Down, checked on 31 March, 30 June, 30 September, and 31 December: Platinum needs an average of Rp100.000 a month (else 35%), Prioritas
  Rp25.000.000 (else 40%). Silver and Gold stay. A list of pre-orders left unpaid also costs discount (section F).
- Six months without a purchase ends the partnership (section J).

So a later tier package needs, per customer: net turnover by month, the first order's gross value, and the group at that time.

## Other facts that touch this package

- Complaints: within 20 days of the resi for goods not received, 2 x 24 hours after delivery for damaged goods (section I). A waiting
  time before points can be used has to be longer than the complaint time.
- Partners may resell from their own stock or as dropshippers (section A): the partner is the buyer in both cases.
- It describes no affiliate program and no shopping balance. Commission to affiliates is only named as something that may lower a price.

## How the settings express it

| Rule there | Setting in Shopkit (SPEC, "Paket B") |
|---|---|
| Partners from Silver up | Siapa yang mendapat poin: the chosen reseller groups |
| 1 point per Rp50.000, accumulated over the year | Belanja per poin Rp50.000; Masa berlaku: per tahun |
| Mid-year and year-end windows, twice at most | Two windows, "maksimal" 1 and 2, and 2 per year in all |
| One kind of reward each time | Always so |
| The rest is void after the year-end window | Berlaku sampai = the last day of that window |
| Cash reward by transfer | A reward that asks for a bank account number |

Berdu's way: Poin dipakai untuk Saldo, "Begitu Terbayar", tidak hangus, and "Langsung jadi saldo".
