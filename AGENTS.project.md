# Silsilah project notes

Read in this order: [docs/silsilah/HANDOFF.md](docs/silsilah/HANDOFF.md), [docs/silsilah/SPEC.md](docs/silsilah/SPEC.md), [docs/silsilah/PLAN.md](docs/silsilah/PLAN.md).

- A family tree for one family per installation, rebuilt (web only) from HERITG (`github.com/Hamanto-Studio/heritg`, MIT). **One shared tree**: every signed-in account sees all of it; people, relationships, and photos belong to no account, so never add a `user_id` owner to them. Edit access is per member (`silsilah_access.can_edit`); admins always edit. One combined menu (`areas: 'combined'`).
- Plugin `silsilah`. RPC methods start with `silsilah`, migrations with `silsilah_`. Access is checked in `server.ts` (`forbidden`, 403 for a viewer's write). Every update and delete carries the row's `version`; a mismatch is 409, never a silent overwrite.
- Pure code shared by the server and the pages lives in `src/features/silsilah/shared/` (types, validation, kinship). It imports nothing from Hono, React, the database, or `cloudflare:*`.
- Ported HERITG files keep their logic and tests; record the source file in a comment at the top. Keep `NOTICE.md` (HERITG's MIT notice).
- The tree layout runs only in the browser (Web Worker), never in the Worker: CPU limits.
- Photos are in R2 under `photos/<sha256>.<ext>`, shared between people with the same photo: delete an object only when no row uses its key.
- No payments, no end-to-end encryption, no English UI, no native apps: decided 2026-11-24.
- Domain words in the UI: "orang" (a person record), "hubungan" (relationship), "pohon" (the tree), "anggota" (an account of the family), "istilah kekerabatan" (kinship terminology).
