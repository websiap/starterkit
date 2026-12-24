# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands (2026-12-24)

- Branch `usecase/silsilah`, worktree `~/Projects/websiap-starterkit-silsilah`. `silsilah/v0.1.0` and `v0.1.1` are tagged and in the installer catalog (visible to all; the user keeps it visible). One install exists: the team's test install on v0.1.0.
- A release review on 2026-12-24 found it fit only after fixes. The user decided SPEC decisions 6 to 9 the same day.
- Done, committed locally, not pushed: the five blockers (W1-W5), the lesser faults with the import limit and `mcp` off, photos in the database without R2, masked names on share links, and first use at 360 px with the new `installer.json` text.
- Branch `backup-chunk-size` (worktree `~/Projects/websiap-starterkit-backup-chunk`, on `origin/main` d5f1554): the dump's size limit, committed locally (c0705ac), tests passed. It needs a push and a pull request to `main`.
- Last run: `check`, `init-project --check`, and the whole suite in two shards passed (587 and 679 tests, 1 skipped).

## Next

1. Get `backup-chunk-size` onto `main`, then pull this branch (GitHub merges `main` into it) and run `check` and the tests.
2. Release decision and tag, only when the user asks.

Not checked: nothing ran on real Cloudflare or a real phone; the import with a `.heritg` file of photos and the import warning were not tried in a browser; updating an install that still has R2 was only read in the installer's code.

Proposed to the user, not built (bigger layout changes):
- A "Bagikan" button on the tree page (the share link is now under Anggota).
- Invite from Anggota itself, instead of the starter's Pengguna page.
- On an empty tree, a first form that asks only for a name, then offers father, mother, and siblings one after another.

## Release condition

**Do not release Silsilah before the `backup-chunk-size` change is on `main` and synced here.** A backup takes 500 rows a chunk, so 500 photos of 64 KB make about 64 MB of text in one chunk.

Migration `silsilah_0005_photos` is reviewed and frozen.

## Open for the user

- A photo upload writes 9 rows. An import at the limit with a photo for every person passes the day's 100,000 rows when it replaces a tree (about 108,000).
- A backup dump writes a 64 KB photo as one 128 KB statement: `sqlite3` loads it; Durable Object SQLite refuses statements over 100 KB, so a future restore tool needs bound values.

## Good to know

- Tests: two shards with `--maxWorkers=2` (the computer is shared).
- Browser checks: run a copy of the worktree from the session scratchpad on port 5190, so this worktree's local data stays. Playwright: `~/Projects/gowa-manager/node_modules/playwright-core`, Chromium in `~/.cache/ms-playwright/chromium-1243`.
- `dumpChunks` in the starter's backup needs a size limit before photos are large: done on branch `backup-chunk-size` from `main`, not on this branch (it arrives by syncing).
- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`).
