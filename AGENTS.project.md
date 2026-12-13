# PosJaga: project notes

Rules for this project branch (`usecase/posjaga`). `AGENTS.md` (from `main`) still applies.

Reading order: `docs/posjaga/HANDOFF.md`, `docs/posjaga/SPEC.md`, `docs/posjaga/PLAN.md`.

- One plugin, `src/features/posjaga/`. RPC methods are prefixed `posjaga`, tables `pj_`, migrations `posjaga_NNNN_<what>`.
- Officers write only through operations (`POST /api/posjaga/sync`), never through a separate route; files are the one
  exception. Each op and its `pj_applied_ops` row are written in one `transactionSync`.
- What an officer sees is the server snapshot with the pending ops replayed on it. Do not store a second copy of it.
- Never delete unsent work without the officer's confirmation: not at logout, not on a 401, not for another account.
- A shift is identified by its id, never by a date, and keeps its own copy of the slot's name and hours.
- `shift_id` null on an exit, stay, or incident update means an admin recorded it.
- Report tables reference `users(id)` without cascade, so an account with history cannot be deleted.
- Never bind one SQL parameter per row (100 at most per query): pass ids as JSON and use `json_each`.
- Files live in R2 (`FILES`) and are read only through the route that checks access.
- The old app (`darsya-satpam`) is the user's own code and may be copied; never its `sites/` files or account ids.
- Domain words: Petugas (`member`), shift, slot (jadwal), kondisi pos, patroli, tamu, menginap, kejadian, tutup shift.
