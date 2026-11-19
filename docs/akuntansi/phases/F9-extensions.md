# F9 Extensions

Goal: features that make the books easier to run day to day or safer with several people. Each item is independent; pick and order them with the user.

Status: outline. Each item is refined into its own section with steps before it starts.

## Items

| Item | Plugin | Summary |
|---|---|---|
| Recurring documents | `automation` (the only `alarm` plugin) | Templates for invoices, bills, journals, and expenses: frequency (weekly, monthly, yearly, every N), start, end or count, create as draft or posted, send the link on creation. The alarm wakes at the next due time, creates due documents with `ctx.write(...)` one per step, and reschedules. History per template. |
| Roles and permissions | `ledger` + possibly a starter hook | Roles inside the books: Pemilik (all), Akuntan (all except users and backups), Staf (create and edit sales, purchases, banking; no reports, no settings, no lock date), Pembaca (read only). Stored per account in a project table; checked in every RPC. If the starter's `auth` cannot attach this cleanly, add a filter on `main` first. |
| Audit log | `ledger` | `audit_events(id, at, user_id, action 'create'|'update'|'delete'|'post'|'lock', source_type, source_id, number, summary, diff JSON)` written in the same write as each change; the drawer's **Riwayat** tab and a global log page with filters. |
| Locking per area | `ledger` | Separate lock dates for sales, purchases, banking, and financial (journals) besides the global one; temporary unlock for a period with a reason and an end time. |
| PPh withholding | `sales`, `purchases` | PPh 23 / 4(2) on invoices (customer withholds: receivable reduced, prepaid tax asset) and bills (we withhold: payable reduced, tax payable); withholding rates as tax rates of kind `withholding`; report of withholdings per period. |
| QRIS payment link | `sales` | "Bayar" on the public invoice page through a QRIS provider (pattern from `usecase/qris-bridge`); a confirmed payment creates a payment received automatically. |
| AI assistant | new plugin | Chat that answers questions from the reports (read-only RPC tools) and drafts documents (invoice, expense, journal) for the user to review and save. Model and keys through settings secrets. |
| Attachments | each document plugin | Attach receipts or PDFs to documents (R2), shown in the drawer. |
| Email with PDF | `sales` | Send the share link (moved here from F3) through Cloudflare Email Sending, and optionally a server-side PDF through Cloudflare Browser Rendering attached to the email. |

## Acceptance criteria (draft)

- AC-F9-01 A recurring monthly invoice created on the 31st runs on the last day of shorter months, never twice for the same period, and resumes after downtime without duplicates.
- AC-F9-02 A Pembaca account gets 403 on every write RPC and sees no edit actions.
- AC-F9-03 Every create, update, delete, and lock change has exactly one audit event written in the same write.

## Log
