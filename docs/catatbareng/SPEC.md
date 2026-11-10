# Catat Bareng

Approved product scope

- One deployment is one household/group and one shared expense book. No teams, joining codes, public signup, income, wallets, transfers, debt splitting, or Convex migration.
- Admin creates users. Every authenticated member can read and change every expense and manage categories; only admins manage accounts/settings.
- Indonesian mobile-first UI composed from starter components. Quick entry, dates, notes, categories, expense editing/deletion, exact category splits and removal of splits.
- Positive integer IDR amounts. Split amounts must total the expense exactly. Dates are calendar dates; household timezone is admin-configurable, default Asia/Jakarta. Weeks start Monday.
- Daily/weekly/monthly totals and category totals over selected inclusive date ranges. Split expenses contribute their allocations, never double-counted. Uncategorized amounts remain visible.
- Categories are archived rather than deleted; history retains names/colors. Archived categories cannot be newly selected but existing offline submissions remain accepted.
- Online mutations notify connected clients immediately. Stale expense edits/deletes are rejected rather than overwriting another member's work.
- Expense deletion is permanent after confirmation. No audit history or trash.
- After an online login, the app can reopen offline and show the last local snapshot. Offline writes are restricted to creating expenses (including category splits from cached categories).
- Pending entries persist on the device, are visibly pending, and use stable operation IDs so retries cannot duplicate expenses. Server validation and session authorization apply to every replay.
- Queue items synchronize independently. Failed items remain visible/editable with actionable reasons; network/session failures retain data. Expired sessions require the same account to log in before replay.
- Account-local snapshots and pending entries must never be presented or replayed as another account. Explicit logout with pending entries offers cancellation or confirmed local discard; no silent loss.
- Offline access cannot immediately observe server-side account revocation. On reconnect, server authorization takes precedence and no private API responses are cached by the service worker.

## Acceptance

1. Two members share expenses and see online changes without manual refresh.
2. Concurrent edits reject stale versions; a stale delete cannot remove newer work.
3. Split validation, positive safe integer bounds and real calendar dates are enforced at the server boundary.
4. Category/date totals count each rupiah once; Monday and timezone boundaries are deterministic.
5. Closing/reopening offline preserves snapshot and queued creates; reconnect retries create exactly once, including after deletion of an already-acknowledged expense.
6. An archived category preserves historical allocations and accepts already-queued creates.
7. Sessions that expire or accounts that are deactivated cannot replay; a different account cannot access the previous queue.
8. Offline edit/delete/category management are disabled; failures never appear as successful saves.
9. Logout cannot silently discard pending work; all account caches are cleared on explicit confirmed logout.
10. Admin controls users and timezone; public signup remains unavailable even if a stale settings value exists.
