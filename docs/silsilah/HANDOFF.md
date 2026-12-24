# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands (2026-12-24)

- Branch `usecase/silsilah`, worktree `~/Projects/websiap-starterkit-silsilah`. Origin has one Silsilah tag, `silsilah/v0.1.1` (`silsilah/v0.1.0` exists only as a local tag); no GitHub Release. The app is visible in the installer catalog; the user keeps it visible. One install exists: the team's test install on v0.1.0.
- A release review on 2026-12-24 found it fit only after fixes. The user decided SPEC decisions 6 to 9 the same day. All fixes are done: the five blockers (W1-W5), the lesser faults with the import limit and `mcp` off, photos in the database without R2, masked names on share links, and first use at 360 px.
- `backup-chunk-size` (c0705ac) is on `main` and merged here (2f1c81c), so the old release condition is met.
- Local commits are not pushed to `origin/usecase/silsilah`.
- Release preparation is done for **v0.2.0** (proposed, the user has not chosen). Nothing is tagged.
- Last run on 2f1c81c: `check`, `init-project --check`, and the whole suite in two shards passed (588 and 680 tests, 1 skipped).
- Checked in the real build on a throwaway copy (port 5190): importing a `.heritg` file with 403 photos worked (37 s); the `/admin/backup` file loaded with `sqlite3` with all 403 photos, byte for byte the same as served; the `.heritg` export of that tree held the same 403 photos.

## Next

1. The user decides about the `.heritg` export limit (below): fix before v0.2.0, or release with it.
2. When the user says so: push `usecase/silsilah`, then tag `silsilah/v0.2.0` (skill `websiap-release`). The local package is built with `RELEASE_USECASE=silsilah RELEASE_VERSION=0.2.0 bun scripts/release.ts`.

Not checked: nothing ran on real Cloudflare or a real phone; the import warning was not tried in a browser; export with a password, and PNG or SVG export of a large tree with photos; updating an install that still has R2 was only read in the installer's code.

Proposed to the user, not built (bigger layout changes):
- A "Bagikan" button on the tree page (the share link is now under Anggota).
- Invite from Anggota itself, instead of the starter's Pengguna page.
- On an empty tree, a first form that asks only for a name, then offers father, mother, and siblings one after another.

## Found: the `.heritg` export stops at 32 MiB

- With photos of about 63 KB each, 525 people export (31.9 MiB) and 530 are refused. Smaller photos allow more (not measured).
- The person sees an English toast, `Invalid .heritg archive: ZIP is larger than 32 MiB.`, and no file. Tried in a browser with 540 photos.
- The import accepts up to 3,000 people with photos, and before a replacing import the page tells the admin to export `.heritg` first. Above the limit there is no copy that can be imported again (the backup SQL has no restore button).
- The limit is `MAX_PORTABILITY_BYTES` (`app/transfer/portability.ts`), used by the import side and by `downloadBlob` too. Not changed.

Migration `silsilah_0005_photos` is reviewed and frozen.

## Open for the user

- A photo upload writes 9 rows. An import at the limit with a photo for every person passes the day's 100,000 rows when it replaces a tree (about 108,000).
- A backup dump writes a 64 KB photo as one 128 KB statement: `sqlite3` loads it; Durable Object SQLite refuses statements over 100 KB, so a future restore tool needs bound values.

## Good to know

- Tests: two shards with `--maxWorkers=2` (the computer is shared).
- Browser checks: run a copy of the worktree from the session scratchpad on port 5190, so this worktree's local data stays. Playwright: `~/Projects/gowa-manager/node_modules/playwright-core`, Chromium in `~/.cache/ms-playwright/chromium-1243`.
- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`).
