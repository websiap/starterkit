# Project locale: plan

Let a project show the starter's own screens in another language, chosen at build time. First user: `websiap-nicostore`
(a store in Malaysia, its own repository, not made yet), whose admins read Bahasa Melayu. A project may not edit starter
files, and the starter's UI text is hardcoded Indonesian, so this has to be a starter change.

Branch `feat/locale`, worktree `../websiap-starterkit-locale`. Ends in a pull request to `main`; the user merges it.

## Agreed with the user (2026-12-16)

- One language per project, set at build time: `locale: 'ms-MY'` in `src/project/config.ts` (`ProjectConfig`). No switcher.
- Indonesian stays in the source as the key: `t('Simpan')`. Without a translation the output is what it is today, so
  existing projects do not change.
- The Malay catalog lives in the starter, for later Malaysian projects too.
- A test fails when a starter string has no Malay translation.
- The starter's own tests keep seeing Indonesian text, also inside a project whose locale is `ms-MY`: they run in every
  project and some assert on text.

Open to the implementer: names, file layout, how variables are passed, how the coverage test finds strings, how the
browser bundle avoids carrying a catalog the project does not use. Prefer the smallest thing that works; no i18n library
unless it clearly earns its place. If an agreed point turns out not to work, stop and ask the user.

## Findings (2026-12-16, on `eede8658dc`)

- About 580 Indonesian strings (462 unique) in 91 non-test files under `src`; about 63 are templates with variables. Found
  by a keyword heuristic, so treat it as a lower bound. Most: `features/auth` 153, `ui` 141, `features/mcp` 76,
  `features/brand` 45, `features/mail` 39, `features/settings` 37, `features/backup` 25, `features/notes` 24, `server` 15.
- `id-ID` or `lang="id"` is hardcoded in 10 files: `src/renderer.tsx`, `src/ui/{shared,period}.ts`, `src/ui/StatCard.tsx`,
  `src/features/backup/admin/Backup.tsx`, `src/features/brand/routes/public/manifest.webmanifest.tsx`,
  `src/features/mcp/{consent.tsx,app/Connections.tsx}`, `src/features/notes/{app/NoteEditor,public/NoteDetail}.tsx`.
- `src/app.config.ts` already has text helpers (`you`, `secretWord`, `LOGIN_WORD`, `authScreenText`); they must work with a
  locale. `address: 'kamu'` is an Indonesian choice: decide what it means under `ms-MY`.
- No `origin/usecase/*` branch changes a starter file under `src` other than `src/durable-objects.ts`, so source merge
  conflicts are unlikely. Branches may still import what you change: `check-branches` shows that.
- `docs/starter/SPEC.md` lists "No i18n" as a non-goal. This reverses it: update it and record why in a new decision
  (`docs/decisions/`, next free number).

## Scope

In: every text a user of the starter's screens, API errors, or emails can see; number and date formats; `<html lang>`.
Out: text a project or plugin writes itself (it writes its own language), MCP tool descriptions meant for models,
currency, time zones, right-to-left, plural rules, and any change to the Indonesian wording.

Malay must be Malaysian, not Indonesian with small edits. False friends to watch: Cadangan (backup) → Sandaran;
Kata sandi → Kata laluan; Pengaturan → Tetapan; Unduh → Muat turun; Unggah → Muat naik; Pengguna stays.

## Status (2026-12-16)

Built on `feat/locale`; the choices left open are recorded in `docs/decisions/0004-build-time-locale.md`. Found on the way: number
entry had to follow the locale too (`src/ui/number.ts` refused `1.5` and would have read `1.500` as 1500), and the text had 731
distinct keys, not 462. Left: a native speaker's review of `src/locale/ms-MY.ts`, and the merge (the user's).

## Done when

- [x] With `locale: 'ms-MY'` set locally (not committed), login, setup, users, settings, backup, brand, mail, and profile
      show no Indonesian; checked in a browser. With no locale, they read as before.
- [x] The coverage test exists, and was seen failing on a string without a translation.
- [x] `bun run check` and `bun run test` pass without a locale, and the starter's tests also pass with `ms-MY` set.
- [x] README, `AGENTS.md` (Language), `docs/plugins/SPEC.md`, `docs/starter/SPEC.md`, the decision, and any skill that
      describes this are updated.
- [ ] Pull request to `main` open, and its `check-branches` result read. Not merged.
- [ ] The pull request says the Malay text still needs a native speaker's review.
