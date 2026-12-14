# PosJaga Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), SPEC.md, then the first unchecked step below.
2. Run `bun install && bun run check && bun run test`. If that fails on a clean tree, fix it first.
3. Look at the reuse map (SPEC 12) before writing a piece.

Rules for every step:

- New behaviour starts with a failing test. Port the matching old test first when there is one.
- `check` and `test` pass at the end of each step; one step is one or more commits prefixed `posjaga:`.
- A migration that was committed is never edited; add another.
- No push, pull request, deploy, or release unless the user asks.
- Changes to `main` (M1, M2) are made from `main` in their own branch, never here.

## Phase 0: project setup

- [x] Branch `usecase/posjaga`, worktree, project names, baseline green
- [x] SPEC.md, PLAN.md, HANDOFF.md, `AGENTS.project.md`
- [x] The user confirms changes M1 and M2 (SPEC 11), passwords for admins, and the 7-day session
- [x] `src/project/config.ts`: disable `home` and `notes`, `roleLabels`, `mobileNav`, `memberPin: 6`;
  `filters.ts` (`auth.homeAfterLogin`); hide public signup in `settings.overrides.ts`
- [x] R2 binding `FILES` (`posjaga-files`) in `wrangler.jsonc` and `src/project/env.d.ts`
- [x] Empty plugin `posjaga` with placeholder `/app` and `/admin`, `/` → `/app`; shared tests pass

## Phase M: changes on `main`

Independent of phases 1–3; must be done before phase 6.

- [x] M1: `memberPin`, pull request 19
- [x] M2: admins set `display_name`, pull request 20 on top of 19
- [x] Both merged into `main` on 2026-12-14 and synced; `bun run init-project --check` passes

## Phase 1: server

- [x] 1.1 `contract.ts`: schedule, sections, ops, limits, with the ported tests of `shift`, `incident`, and `ops`
- [x] 1.2 Migration `posjaga_0001_reports` (one migration, every table); `shift.start`, `section.save`,
  `shift.submit`; idempotency, batch rules, one open shift (AC 1, 4)
- [x] 1.3 Guest ops; remaining, overnight history, shared list, 150 visits (AC 8)
- [x] 1.4 Incident ops; forward-only status, late updates (AC 5)
- [x] 1.5 `GET state`, `POST sync`, own reports with guests as of submission; ownership (AC 6)
- [x] 1.6 An account with reports cannot be deleted (AC 9)

## Phase 2: offline core

- [x] 2.1 IndexedDB store: snapshot, outbox, files, keyed by user
- [x] 2.2 Replay of pending ops on the snapshot (port of `applyOpToDraft` and its tests)
- [x] 2.3 Sending: order, 50 ops / 400 KB, tab lock, 401, network errors, incomplete answers
- [x] 2.4 Refused ops: retry, discard with dependents
- [x] 2.5 Service worker, shell marker, `start`, `session`, `offlineUser`, `logout`; shared phone (AC 7)
- [x] 2.6 Browser check on a production build: reload offline, send after reconnecting

## Phase 3: officer app

- [x] 3.1 Start screen, home in three steps, status line, "Perlu diperiksa"
- [x] 3.2 Sections A, B, and E
- [x] 3.3 Guests: arrival, exit, overnight, detail, `/app/guests`
- [x] 3.4 Incidents: record, detail, update
- [x] 3.5 Closing the shift. It is an ordinary page: the bottom bar stays, and leaving keeps the answers
- [x] 3.6 History and report detail
- [x] 3.7 Browser check at 390 px, online and offline (AC 2 without files, AC 3)

## Phase 4: photos and recordings

- [x] 4.1 Uploads, limits, type from bytes, cleanup when saving fails
- [x] 4.2 Reading: access rules, thumbnails, `Range` (AC 6)
- [x] 4.3 Files in the outbox; `shift.submit` waits for them
- [x] 4.4 Photo picker and strip, voice recorder, speech-to-text in the forms
- [x] 4.5 `backupNote`; browser check of AC 2 in full

## Phase 5: admin

- [x] 5.1 Schedule page and `posjaga.institution`
- [x] 5.2 Reports: list, filters, detail, print view
- [x] 5.3 Guests: list, filters, exit, overnight
- [x] 5.4 Incidents: list, filters, detail, update
- [x] 5.6 Delete a report (asked for on 2026-12-14)
- [x] 5.5 Home: open incidents, on duty, today, 20 s refresh

## Phase 6: before release

- [x] 6.1 All of SPEC 13 checked, backup and restore included (AC 10)
- [ ] 6.2 Real phones: Android Chrome and iPhone Safari (camera, microphone, speech, installed app, airplane mode). The
  old app never finished this check
- [x] 6.3 Default name, icon, `src/project/installer.json`, project section in README.md
- [ ] 6.4 Deploy or release when the user asks; R2 must be enabled on that Cloudflare account

## Log

- 2026-12-14: Spec and plan written from the old app at `93195ae` and `main` at `55b7076ad`. The user confirmed the name,
  the 6-digit PIN, the same features with needed fixes, reuse of their old code, and that the old app is not in
  production.
- 2026-12-14: M1 and M2 opened as pull requests. Phases 1 to 5 built. Server, outbox, and sending have tests; the screens
  have not been through the browser checks (2.6, 3.7, 4.5, 6.1) yet.
- 2026-12-14: Browser checks in ego-browser done, on a production build with the server switched off for the offline parts.
  They found and led to fixes for: notices over the bottom bar and the save button, a refused entry that lost the
  guest's name, date filters that could not be typed in, unreadable prints in dark mode, and filters wider than a phone.
  The recorder and speech-to-text were checked with made-up input, not a microphone; the camera button opens the camera
  chooser.
- 2026-12-14: Version 0.1.0 tagged. After it: the schedule is split automatically (the user chose even splitting and a post
  guarded for 24 hours); checked in ego-browser.
- 2026-12-14: The admin menu is grouped. Several patrol activities can be recorded at once (the user chose activities, not
  a list of places, with findings marked one by one); checked in ego-browser.
- 2026-12-14: Version 0.2.0 tagged.
