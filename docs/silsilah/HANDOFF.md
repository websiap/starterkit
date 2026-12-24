# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands (2026-12-24)

- Branch `usecase/silsilah`, worktree `~/Projects/websiap-starterkit-silsilah`. Origin has the tags `silsilah/v0.1.1` and `silsilah/v0.2.0` (`silsilah/v0.1.0` exists only as a local tag); no GitHub Release. The app is visible in the installer catalog; the user keeps it visible. One install exists: the team's test install on v0.1.0.
- A release review on 2026-12-24 found it fit only after fixes. The user decided SPEC decisions 6 to 9 the same day. All fixes are done: the five blockers (W1-W5), the lesser faults with the import limit and `mcp` off, photos in the database without R2, masked names on share links, and first use at 360 px.
- `backup-chunk-size` (c0705ac) is on `main` and merged here (2f1c81c), so the old release condition is met.
- **v0.2.0 is released** (2026-12-24, the user's permission): `silsilah/v0.2.0` at ffed9f1. The Release workflow (run 51538850220) passed, including the upload to the installer's bucket. No Worker was deployed.
- The `.heritg` export limit (32 MiB, English error) is fixed: one limit of 234 MB for export, import, and unpacked size (SPEC, "File size"). Import no longer refetches every query after each photo.

## Measured (the `.heritg` round trip)

Chromium on this computer, 360 px, CPU slowed 4 times, JS heap capped at 512 MB, photos of about 63 KB, local server. All three sizes kept every person, photo, and relationship.

| Photos | File | Export | Export with password | Read the file | Send | Peak tab memory |
| --- | --- | --- | --- | --- | --- | --- |
| 540 | 33 MiB | 16 s | 9 s | 14 s | 73 s | 0.7 GB |
| 1,000 | 61 MiB | 24 s | 26 s | 16 s | 86 s | 0.9 GB |
| 3,000 | 182 MiB | 47 s | 46 s | 39 s | 132 s | 1.8 GB |

Not proven: a real phone. A tab of 1.8 GB may be closed by a phone with little memory; no smaller limit was set, because it would leave large trees without a copy.

## Next

1. Try v0.2.0 as a real install: a fresh one from the catalog, and the update of the team's v0.1.0 test install (its R2 photos are not carried over), on a real phone.
2. The user decides the two open points below on large trees.

Not checked: nothing ran on real Cloudflare or a real phone (upload time of 3,000 photos over a mobile network is unknown; the page must stay open); PNG or SVG export of a large tree with photos; updating an install that still has R2 was only read in the installer's code. The HERITG repository now answers 404, so the 32 MB named for the original app is the limit the port brought with it, not checked again.

Proposed to the user, not built (bigger layout changes):
- A "Bagikan" button on the tree page (the share link is now under Anggota).
- Invite from Anggota itself, instead of the starter's Pengguna page.
- On an empty tree, a first form that asks only for a name, then offers father, mother, and siblings one after another.

Migration `silsilah_0005_photos` is reviewed and frozen.

## Open for the user

- Adding people one by one has no limit, so a tree above 3,000 people can be exported but its import is refused.
- A photo upload writes 9 rows. An import at the limit with a photo for every person passes the day's 100,000 rows when it replaces a tree (about 108,000).
- A backup dump writes a 64 KB photo as one 128 KB statement: `sqlite3` loads it; Durable Object SQLite refuses statements over 100 KB, so a future restore tool needs bound values.

## Good to know

- Tests: two shards with `--maxWorkers=2` (the computer is shared).
- Browser checks: run a copy of the worktree from the session scratchpad on port 5190, so this worktree's local data stays. Playwright: `~/Projects/gowa-manager/node_modules/playwright-core`, Chromium in `~/.cache/ms-playwright/chromium-1243`.
- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`).
