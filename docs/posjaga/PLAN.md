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
- [ ] The user confirms the "proposed" rows of SPEC 1 and changes M1 and M2 (SPEC 11)
- [ ] `src/project/config.ts`: disable `home` and `notes`, `roleLabels`, `mobileNav`, `passwordMinLength: 6`;
  `filters.ts` (`auth.homeAfterLogin`); hide public signup in `settings.overrides.ts`
- [ ] R2 binding `FILES` (`posjaga-files`) in `wrangler.jsonc` and `src/project/env.d.ts`
- [ ] Empty plugin `posjaga` with placeholder `/app` and `/admin`, `/` → `/app`; shared tests pass

## Phase M: changes on `main`

Independent of phases 1–3; must be done before phase 6.

- [ ] M1: `pinLength`, with tests and README; decide the failed-login limit for PINs
- [ ] M2: admins set `display_name` when adding and editing an account
- [ ] After each merge: `bun run sync-main`; then replace `passwordMinLength` with `pinLength: 6`

## Phase 1: server

- [ ] 1.1 `contract.ts`: schedule, sections, ops, limits, with the ported tests of `shift`, `incident`, and `ops`
- [ ] 1.2 Migration `posjaga_0001_shifts` (schedule, shifts, applied ops); `shift.start`, `section.save`,
  `shift.submit`; idempotency, batch rules, one open shift (AC 1, 4)
- [ ] 1.3 Migration `posjaga_0002_guests`; guest ops; remaining, overnight history, shared list, 150 visits (AC 8)
- [ ] 1.4 Migration `posjaga_0003_incidents`; incident ops; forward-only status, late updates (AC 5)
- [ ] 1.5 `GET state`, `POST sync`, own reports with guests as of submission; ownership (AC 6)
- [ ] 1.6 An account with reports cannot be deleted (AC 9)

## Phase 2: offline core

- [ ] 2.1 IndexedDB store: snapshot, outbox, files, keyed by user
- [ ] 2.2 Replay of pending ops on the snapshot (port of `applyOpToDraft` and its tests)
- [ ] 2.3 Sending: order, 50 ops / 400 KB, tab lock, 401, network errors, incomplete answers
- [ ] 2.4 Refused ops: retry, discard with dependents
- [ ] 2.5 Service worker, shell marker, `start`, `session`, `offlineUser`, `logout`; shared phone (AC 7)
- [ ] 2.6 Browser check on a production build: reload offline, send after reconnecting

## Phase 3: officer app

- [ ] 3.1 Start screen, home in three steps, status line, "Perlu diperiksa"
- [ ] 3.2 Sections A, B, and E
- [ ] 3.3 Guests: arrival, exit, overnight, detail, `/app/guests`
- [ ] 3.4 Incidents: record, detail, update
- [ ] 3.5 Closing the shift. Check whether `focus` also hides the phone's bottom bar; if not, use a full-screen sheet or
  propose a change on `main`
- [ ] 3.6 History and report detail
- [ ] 3.7 Browser check at 390 px, online and offline (AC 2 without files, AC 3)

## Phase 4: photos and recordings

- [ ] 4.1 Migration `posjaga_0004_files`; uploads, limits, type from bytes, cleanup when saving fails
- [ ] 4.2 Reading: access rules, thumbnails, `Range` (AC 6)
- [ ] 4.3 Files in the outbox; `shift.submit` waits for them
- [ ] 4.4 Photo picker and strip, voice recorder, speech-to-text in the forms
- [ ] 4.5 `backupNote`; browser check of AC 2 in full

## Phase 5: admin

- [ ] 5.1 Schedule page and `posjaga.institution`
- [ ] 5.2 Reports: list, filters, detail, print view
- [ ] 5.3 Guests: list, filters, exit, overnight
- [ ] 5.4 Incidents: list, filters, detail, update
- [ ] 5.5 Home: open incidents, on duty, today, 20 s refresh

## Phase 6: before release

- [ ] 6.1 All of SPEC 13 checked, backup and restore included (AC 10)
- [ ] 6.2 Real phones: Android Chrome and iPhone Safari (camera, microphone, speech, installed app, airplane mode). The
  old app never finished this check
- [ ] 6.3 Default name, icon, `src/project/installer.json`, project section in README.md
- [ ] 6.4 Deploy or release when the user asks; R2 must be enabled on that Cloudflare account

## Log

- 2026-12-14: Spec and plan written from the old app at `93195ae` and `main` at `55b7076ad`. The user confirmed the name,
  the 6-digit PIN, the same features with needed fixes, reuse of their old code, and that the old app is not in
  production.
