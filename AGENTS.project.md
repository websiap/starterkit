# Silsilah project notes

Read in this order: [docs/silsilah/HANDOFF.md](docs/silsilah/HANDOFF.md), [docs/silsilah/SPEC.md](docs/silsilah/SPEC.md), [docs/silsilah/PLAN.md](docs/silsilah/PLAN.md).

- A family tree for one family per installation, rebuilt (web only) from HERITG (`github.com/Hamanto-Studio/heritg`, MIT). **One shared tree**: every signed-in account sees all of it; people, relationships, and photos belong to no account, so never add a `user_id` owner to them. Edit access is per member (`silsilah_access.can_edit`); admins always edit. One combined menu (`areas: 'combined'`).
- Plugin `silsilah`. RPC methods start with `silsilah`, migrations with `silsilah_`. Access is checked in `server.ts` (`forbidden`, 403 for a viewer's write). Every update and delete carries the row's `version`; a mismatch is 409, never a silent overwrite.
- Pure code shared by the server and the pages lives in `src/features/silsilah/shared/` (types, validation, kinship). It imports nothing from Hono, React, the database, or `cloudflare:*`.
- Ported HERITG files keep their logic and tests; record the source file in a comment at the top. Keep `NOTICE.md` (HERITG's MIT notice).
- The tree layout runs only in the browser (Web Worker), never in the Worker: CPU limits.
- Photos are rows of `silsilah_photos`, keyed `photos/<sha256>.<ext>` and shared between people with the same picture. Delete one only with `dropUnusedPhoto`: a history line that can still be undone keeps it (`silsilah_changes.photo_key`).
- No payments, no end-to-end encryption, no English UI, no native apps: decided 2026-11-24.
- Domain words in the UI: "orang" (a person record), "hubungan" (relationship), "pohon" (the tree), "anggota" (an account of the family), "istilah kekerabatan" (kinship terminology).
- Photos: `photo-file.ts` decides the type from the bytes (JPEG, PNG, WebP; never the file name). A route file that exports `upload` takes only multipart, so removing a photo is `DELETE /people/:id/no-photo`.
- Import: the browser parses and validates, the server stages chunks in `silsilah_import_*` (rowless) and commits on the last chunk in one write (`importChunk` in `server.ts`). Nothing in the tree changes before that. Photos are uploaded one by one afterwards.
- Ported HERITG code in `app/tree/` and `app/transfer/` keeps its tests. Tests run in workerd, which has no DOM: `app/tree/testSupport.ts` reads exported SVG text. Do not add a dependency (a DOM library, `rork-plist`) without asking.
- Every write method returns a `SilsilahError` (`{ error, status }`) instead of throwing; `afterWrite` sends `changed` to open sockets only for results that are not errors.
- Undo: every history line may carry an `undo` payload (`silsilah_changes.undo`), and `batch` ties the lines of one action; `undoLast` runs inside `storage.transactionSync` so a refused step undoes the ones before it. Imports have no payload on purpose.
- Share links: `routes/public/s/[token]/` serves server-rendered pages from `silsilahShared*`; the token is random, only its SHA-256 is stored, and a wrong, revoked, or expired token all answer 404. Never show a living person's dates, notes, address, or photo there, and unless the link has `show_living`, never their name: every name on a shared page goes through `sharedView` in `server.ts`.
- Offline: `offline-worker.ts` is served as `/silsilah-sw.js`. It never caches or queues writes; bump `WORKER_VERSION` when its logic changes. The client `start`, `session`, `offlineUser`, and `logout` hooks (client.ts) register it, remember the user, and clear the kept data.
