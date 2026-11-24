# Silsilah Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test && bun run build` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No remote deploy, secret change, bucket creation, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `plugin.ts` RPC → thin routes. RPC names start with `silsilah`, migrations with `silsilah_`.
- Ported HERITG code keeps its tests, moved next to it and run by Vitest in workerd (pure modules) or jsdom where the starter allows it. Source checkout: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` (commit `0bf58be`, 2026-11-05).
- Tests of the plugin sit next to it (`src/features/silsilah/*.test.ts`) and call the real Worker.

## Steps

### 0. Preparation
- [x] Study HERITG; decide web only, accounts required, one family per installation, one shared tree, no payments (2026-11-24).
- [x] Worktree `~/Projects/websiap-starterkit-silsilah`, branch `usecase/silsilah` from `main` `0b87207`; `bun run init-project silsilah` (Worker `silsilah`, class `SilsilahDb`).
- [x] SPEC.md, PLAN.md, HANDOFF.md, `AGENTS.project.md`.
- [x] Visual spec `spec-interactive.html` and clickable prototypes in `prototypes/` (starter theme, made-up family).
- [x] User reviews the spec; all five questions decided as recommended (2026-11-24).
- [x] `src/project/config.ts` (`appName`, `areas: 'combined'`, `disabled: ['notes']`), `src/project/env.d.ts` (`PHOTOS: R2Bucket`), `r2_buckets` in `wrangler.jsonc` (bucket `silsilah-files`, created by `bun run deploy`), `NOTICE.md` with HERITG's MIT notice.

### 1. Data and API
- [x] Port `types.ts`, the validation parts of `domain.ts`, `relationshipRoles.ts`, `birthOrder.ts` into `silsilah/shared/`, with their tests. (`domain.ts` works on HERITG's local `AppData`, so its rules were rewritten as `shared/validation.ts` instead of copied; `types.ts` drops `treeId` and gains `photoKey`, `photoUrl`, `isDeceased`, `version`.)
- [x] Migration `silsilah_0001_tree`: people, relationships (unique pair indexes), access, changes, meta.
- [x] `settings.ts`: title, terminology, hideLivingDetails.
- [x] `server.ts` + RPC: tree read with revision, person CRUD, relationship CRUD, version checks, ancestor-cycle check, history rows, access rules.
- [x] Routes under `/api/silsilah` (SPEC "API"), `ETag`/`304` on `/tree`.
- [x] Tests: viewer writes answer 403; editor and admin write; stale `version` answers 409; duplicate and self relationships refused, either endpoint order; wrong subtype for kind; death before birth; ancestor cycle; deleting a person removes their relationships and unlinks an account; history written in the same write; revision rises on each write and never on a read; `hideLivingDetails` for viewers.

### 2. The tree, read-only
- [x] Port `layout.ts`, `connectionPlan.ts`, the corridor and routing modules, `treePreparation.worker.ts`, with their tests (`scene.ts` is Excalidraw-only and was not ported; 586 tests in workerd, exported-SVG tests read the SVG text with `testSupport.ts` because workerd has no DOMParser).
- [x] Port `kinship.ts` with its tests; the terminology choice.
- [x] `/app` Pohon: SVG canvas (Focus, Full, Fan), selection panel, zoom/fit/center, depth controls, Tampilan sheet ("Ini saya", terminology).
- [x] `/app/orang` list and `/app/orang/:id` profile; command palette search.
- [x] Browser check with a large fixture: 208 people seeded through the API (Full view ready in 3 s, Focus, Fan, list, profile; no console errors). HERITG's own 500-person layout cases run as unit tests.

### 3. Editing
- [x] Person editor (dialog), add relative from the selected person, relationship dialog (subtype, dates), delete with confirmation.
- [x] Photo crop and upload (`images.ts`, `PhotoCropDialog`), R2, serving route, orphan cleanup.
- [x] Live updates: `/api/silsilah/live`, `fetch`/`init`/`afterWrite` hooks, refetch on a newer revision keeping the selection and camera, reconnect with backoff.
- [x] 409 handling in the UI: toast, refetch, the dialog keeps the user's input.
- [x] Tests: photo type by bytes, size limit, shared key kept while another row uses it; a socket gets `changed` after a write and not after a read.

### 4. Members and history
- [x] `/app/anggota`: edit access toggle, link account to person (admin); a member links themselves.
- [x] `/app/riwayat` and the history on the profile.
- [x] Tests: a member cannot change another's access or link; one person linked to at most one account; deleting an account keeps the tree and the history.

### 5. Import and export
- [x] Port `heritgArchive.ts` (encrypted envelope, ZIP, checksums) and `portability.ts` (GEDCOM in and out, legacy JSON) with their tests and `tests/compatibility/heritg-v1` fixtures. (The archives from the first iOS version are property lists; reading them needs `rork-plist`, a new dependency, so they are refused with a clear message. Base64 is a small local module.)
- [x] Export: `.heritg` with photos fetched from the server, GEDCOM 7, PNG, SVG; privacy choices.
- [x] Import (admin): parse and validate in the browser, chunked `/import` into staging tables, commit in one write, then photos one by one; "replace the tree" confirmation.
- [x] Tests: a cut-off import changes nothing; limits; replace keeps accounts and access but unlinks people that are gone; round trip `.heritg` export → import gives the same records.

### 6. Deploy notes
- [x] Check whether turning R2 on needs a payment method on the account. README block: what Silsilah is, R2 requirement, photos not in the database backup, `.heritg` export as the complete backup. (Cloudflare's R2 pages say an R2 subscription is added through checkout and are silent about a card; the README says so and tells the owner to check their dashboard.)
- [ ] Deployed once to a test account (needs the user).

### Later
- [ ] Offline reading (SPEC "Later phases").
- [ ] Public read-only link.
- [ ] Undo of one's own last edit.
- [ ] Duplicate finder and merge.

## Log

- 2026-11-24: Decided with the user: web only; accounts required; one installation per family in the user's own Cloudflare account (server-readable data, no end-to-end encryption); one shared tree; no payments. Project name `silsilah`.
- 2026-11-24: Spec questions decided as recommended: R2 required for photos; new members are viewers; offline is read-only and later; no public link in the first version; ancestor cycles refused at write time.
- 2026-11-24: Phase 1 done. A person's relations are sent with the create (`relations: [{ ofPersonId, role }]`, the new person is the `role` of `ofPersonId`); all checks run before any write, so a refused relation leaves nothing behind. Bucket renamed `silsilah-files` (the spec's `<worker-name>-files`).
- 2026-11-24: Phase 2 done. Photos are fetched once and drawn as data URLs (SVG images cannot load other URLs). The chart sits on a fixed light sheet in both themes (its colors are part of the PNG/SVG exports). A new dev dependency (a DOM for tests) was refused, so tests use `testSupport.ts`.
- 2026-11-24: Phase 3 done. The photo is removed through `DELETE /people/:id/no-photo` (a route file that exports `upload` takes only multipart, so the DELETE lives in its own file). A person's relations are sent as `relations: [{ ofPersonId, role }]`. After a 409 the editors keep the typed values and take the stored version as their new base, so a second Save overwrites knowingly. Checked in two headless browsers: add, edit, conflict, photo, add relative, delete relationship and person, live count.
- 2026-11-25: Phase 4 done (Anggota and Riwayat pages, member rule tests).
- 2026-11-25: Phase 5 done. Import and export live at `/app/impor-ekspor`; `GET /api/silsilah/export` feeds the files, `POST /api/silsilah/import` takes chunks into staging tables (`silsilah_0002_import`, not in backups) and the last chunk commits in one write. A `.heritg` without a password is a plain ZIP; with one it is sealed. PNG and SVG use the same layout code as the canvas. Checked in a browser: all four downloads, a sealed archive back in with a wrong and a right password, replace with the title typed (212 people, relationships, and the photo restored).
