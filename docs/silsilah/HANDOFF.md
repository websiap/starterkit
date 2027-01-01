# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands (2027-01-01)

- Branch `usecase/silsilah`, worktree `~/Projects/websiap-starterkit-silsilah`. Latest tag: `silsilah/v0.2.2` (`silsilah/v0.1.0` exists only locally); no GitHub Release. The app is visible in the installer catalog; the user keeps it visible. One install exists: the team's test install on v0.1.0.
- **0.2.3 is prepared locally (not tagged or pushed yet)**, synced with starter `main` `14b732e3f7` (`7cdb55d14d`).
  - No new migrations since `silsilah/v0.2.2`.
  - `src/features/silsilah/app/PeoplePage.tsx`: enabled `mobileCards` on `DataTable` and changed the name link to `sm:truncate` so long names wrap on phones while staying truncated on desktop (`>= 640px`). All columns remain visible and `cardLabel`/`cardHidden` are not needed (headers are plain text).
  - `src/features/silsilah/app/MembersPage.tsx`: left unchanged; its existing stacked mobile layout (`max-md:flex-col`) is readable and reachable at 360 px with no overflow.
  - Checked all app and starter pages at 360 px: zero horizontal overflow on every page.
  - Release notes for `## 0.2.3` are in `src/project/release-notes.md`.
- Living-person name hiding on share links (`sharedView`, `silsilah_shares.show_living`) and `silsilah.hideLivingDetails` are untouched since `silsilah/v0.2.1`.

## Measured (the `.heritg` round trip)

Chromium on this computer, 360 px, CPU slowed 4 times, JS heap capped at 512 MB, photos of about 63 KB, local server. All three sizes kept every person, photo, and relationship.

| Photos | File | Export | Export with password | Read the file | Send | Peak tab memory |
| --- | --- | --- | --- | --- | --- | --- |
| 540 | 33 MiB | 16 s | 9 s | 14 s | 73 s | 0.7 GB |
| 1,000 | 61 MiB | 24 s | 26 s | 16 s | 86 s | 0.9 GB |
| 3,000 | 182 MiB | 47 s | 46 s | 39 s | 132 s | 1.8 GB |

Not proven: a real phone. A tab of 1.8 GB may be closed by a phone with little memory; no smaller limit was set, because it would leave large trees without a copy.

## Next

1. Review the local 0.2.3 commits, push `usecase/silsilah`, and tag `silsilah/v0.2.3` when ready.
2. Take the screenshots in the installer's catalog again (from v0.2.1 / 0.2.3).
3. Try the release as a real install: a fresh one from the catalog, and the update of the team's v0.1.0 test install (its R2 photos are not carried over), on a real phone.
4. The user decides the two open points below on large trees.
5. Later: remove the empty band above the fan view (`.family-explorer` in `tree.css` starts 96 px down, 76 px on a phone): room for a toolbar of HERITG that this app does not have.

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

- `tree.css` is outside Tailwind's layers: any rule in it beats a page's classes. `treeCss.test.ts` guards the size of the sheet.
- The sheet must stay in a grid row: in a flex column Chromium gives `cqh` as 0 and the view menu collapses.
- The public pages have no dark theme (the starter's stylesheet), so a share link is light in both.
- Tests: use `--maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` on a shared machine.
- Browser checks: run with a separate `--persist-to` / `persistState.path` directory so `.wrangler/state` stays untouched. Playwright: a `playwright-core` under `~/.npm/_npx/*/node_modules`, Chromium in `~/.cache/ms-playwright/chromium-1243`.
- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`).
