# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands (2026-12-24)

- Branch `usecase/silsilah`, worktree `~/Projects/websiap-starterkit-silsilah`. `silsilah/v0.1.0` and `v0.1.1` are tagged and in the installer catalog (visible to all; the user keeps it visible). One install exists: the team's test install on v0.1.0.
- A release review on 2026-12-24 found it fit only after fixes. The user decided SPEC decisions 6 to 9 the same day.
- Doing, one local commit per part, nothing pushed: **A** (the five blockers W1-W5) done; **B** (the lesser faults, decisions 8 and 9) done; **C** photos into the database (`silsilah_0005_photos`), R2 removed; then decision 7 (masked names on the share link, `silsilah_0006`); **D** first use by an ordinary person at 360 px, and `src/project/installer.json`; **E** report on the installer (read only).
- Last run for B: `check` and `init-project --check` pass; whole suite in two shards passed.

## Next

Part C. Measure the import again once photos are database rows: at the limit it writes 81,025 of 100,000 a day before photos.

## Good to know

- Tests: two shards with `--maxWorkers=2` (the computer is shared).
- Browser checks: run a copy of the worktree from the session scratchpad on port 5190, so this worktree's local data stays. Playwright: `~/Projects/gowa-manager/node_modules/playwright-core`, Chromium in `~/.cache/ms-playwright/chromium-1243`.
- `dumpChunks` in the starter's backup needs a size limit before photos are large: done on branch `backup-chunk-size` from `main`, not on this branch (it arrives by syncing).
- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`).
