# Silsilah Spec

Status: agreed 2026-11-24, every open question decided as recommended (see the end). Progress lives in [PLAN.md](./PLAN.md). The visual version is [spec-interactive.html](./spec-interactive.html); this file stays canonical, so change both together.

Branch `usecase/silsilah` rebuilds the web app of **HERITG** ([github.com/Hamanto-Studio/heritg](https://github.com/Hamanto-Studio/heritg), MIT) on this starter: a family tree with Indonesian kinship terms.

Starter files stay as on `main`. Everything new lives in the project's plugin (`src/features/silsilah/`), `src/project/`, and the shared files. Merge `main` regularly (`bun run sync-main`).

## Decisions so far (2026-11-24)

1. **Web only.** HERITG's iOS (`ios/`) and Android (`android/`) apps are not rebuilt. No API for them.
2. **Accounts required.** HERITG's "no account, local only" mode is dropped. Every page except login and the public home needs a session.
3. **One installation is one family.** It runs in the user's own Cloudflare account, so the data on the server is readable to that family's admin, as in every starter project. HERITG's end-to-end encryption (encrypted IndexedDB, encrypted share snapshots, encrypted sync) is dropped.
4. **One shared tree.** Every signed-in account sees the same tree. There is no tree list.
5. **No payments.** HERITG's Family+ (paid device sync, DOKU checkout, entitlements) is dropped: the server is the source of the data, so every device already sees the same tree.

## Decisions of 2026-12-24 (after the release review, decided by the user)

The measure for every choice: lower the barrier for ordinary people to install and use the app.

6. **Photos live in the database**, at most 400 px and 64 KB each. R2 is not used, so installing needs no payment method. Changed on 2026-12-24 from "R2 is required" (question 1).
7. **The public read-only link masks living people's names**, children included; an admin may choose per link to show them. Links made before this are masked too.
8. **Import is limited to 3,000 people and 6,000 relationships**, said before a file is chosen and refused on the server before anything is written.
9. **The `mcp` plugin is disabled.**

## HERITG in short

Monorepo with three local-first clients. The web client (`web/`, React 19, about 36,000 lines in `src/` with tests) keeps every tree in encrypted IndexedDB and renders it on an SVG canvas. Its backend (share uploads, Google sign-in, Family+ sync, billing) is a Cloud Run service that is **not** in the repository; `web/cloudflare/worker.ts` only proxies to it. So the server side is written here from scratch.

### What is carried over

| HERITG (`web/src`) | Here | How |
|---|---|---|
| `types.ts`, `domain.ts` (people, relationships, validation rules) | `silsilah/shared/` | Ported. Pure TypeScript, imported by both `server.ts` (rules) and the pages (same validation before sending). |
| `kinship.ts`, `relationshipRoles.ts`, `birthOrder.ts`, `KINSHIP_PROFILES.md` | `silsilah/shared/kinship/` | Ported with its tests. Regional terminologies: Indonesian, Javanese (Yogyakarta, East Java), Cirebon, Sundanese, six Batak profiles. |
| `layout.ts`, `scene.ts`, `connectionPlan.ts`, the `*Corridors.ts` routing, `obstacleRouter.ts`, `treePreparation.worker.ts` | `silsilah/app/tree/` | Ported with their tests. The deterministic layout and connector routing are HERITG's most valuable code. |
| `SvgTreeCanvas.tsx`, `SvgTreeScene.tsx`, `FanChart.tsx`, `FamilyExplorer.tsx`, `FamilyViewControls.tsx`, `canvasViewport.ts`, `familyMotion.ts` | `silsilah/app/tree/` | Ported, restyled with the starter's components (shadcn, Tailwind). Views: Focus, Full, Fan. |
| `PersonEditor.tsx`, `RelativeDialog.tsx`, `RelationshipDialog.tsx`, `PeopleView.tsx`, `PersonPicker.tsx`, `PhotoCropDialog.tsx`, `images.ts`, `DatePickerField.tsx`, `CityField.tsx`, `lifeSummary.ts`, `personName.ts` | `silsilah/app/` | Rewritten on the starter's form, dialog, and data-table components; the logic is kept. |
| `heritgArchive.ts`, `portability.ts` (`.heritg`, GEDCOM 5.5.1/7, legacy JSON), `chartExport.ts` (PNG, SVG), `exportPrivacy.ts` | `silsilah/app/transfer/` | Ported. Runs in the browser; the server receives validated records. |
| `i18n.ts` | | Only the Indonesian strings. The starter's UI is Indonesian only. |

The ported files keep HERITG's MIT copyright notice (`src/features/silsilah/NOTICE.md`).

### What is dropped

- `db.ts`, `cryptoStorage.ts`, `store.tsx` as a local database: replaced by the server and a client cache.
- `accountAuth.ts`, `AccountSettings.tsx`: the starter's login (password, optional Google).
- `accountSync*.ts`, `SyncResolutionDialog.tsx`: no sync; edits go to the server.
- `encryptedSharing.ts`, `SharePanel.tsx`, `SharedTreeApp.tsx`: relatives get an account instead. A public read-only link is not in the first version (question 4).
- `ProProvider.tsx`, `ProPaywallDialog.tsx`, `billingAttempt.ts`, `FamilyPlus*`, `Payment*`, `PendingPayment.tsx`: no payments.
- `ExcalidrawTreeCanvas.tsx` and the `@excalidraw/excalidraw` dependency: a fallback canvas, heavy; the SVG canvas is the one kept.
- `bugReport.ts`, `ReportBugSheet.tsx`, `debugContext.ts`, `stagingWorkerRefresh.ts`, the Vercel and Cloud Run deployment, the release skill.
- The English UI.
- Several trees per user (`createTree`, `copyFocusedTree`, tree list).

## Language

As the starter: code, comments, docs in English; UI text and API errors in Indonesian.

## Accounts and access

The starter's accounts and roles. One combined menu (`areas: 'combined'` in `src/project/config.ts`).

| | Admin | Member, editor | Member, viewer |
|---|---|---|---|
| See the tree, people, photos, kinship terms | yes | yes | yes |
| Add, edit, delete people and relationships, upload photos | yes | yes | no |
| Import into the tree, replace the tree | yes | no | no |
| Export (`.heritg`, GEDCOM, PNG, SVG) | yes | yes | yes |
| See the change history | yes | yes | yes |
| Accounts, edit access, settings, backup | yes | no | no |

- **Edit access is per member**, stored in the plugin's table `silsilah_access` (`user_id`, `can_edit`). A member without a row is a viewer (question 2). The admin toggles it on `/app/anggota`.
- Write routes check access in `server.ts` from the caller's id and role passed by the route: a viewer's write answers `403` (`forbidden`, "Kamu hanya bisa melihat silsilah ini."). Nothing in the tree belongs to an account, so there is no 404-for-others rule: every record is visible to every signed-in account.
- **"Ini saya".** An account may be linked to one person in the tree (`silsilah_access.person_id`). Kinship terms are then shown from that person's point of view by default ("Paman", "Sepupu"), and the tree opens on them. The admin links any account; a member links only their own account to a person no other account is linked to.
- Public signup stays off by default. The admin creates accounts, or turns on Google login and public signup (starter settings): new members are viewers until given edit access.
- Deleting an account deletes its `silsilah_access` row (ON DELETE CASCADE). People, relationships, and photos stay: they belong to the family, not the account. History rows keep the account's name as written at the time.

## Data model

Migrations are named `silsilah_0001_*`, `after: ['auth']`. Ids are random text (`crypto.randomUUID()`), the format HERITG archives use, so `.heritg` imports keep their ids. Times are ISO 8601 instants as text, calendar dates `yyyy-MM-dd` (HERITG's `DATA_FORMAT.md` section 4).

| Table | Columns | Notes |
|---|---|---|
| `silsilah_people` | `id`, `display_name`, `gender` (`female`, `male`, `unspecified`), `birth_date`, `birth_date_precision` (`exact`, `month`, `year`), `death_date`, `is_deceased`, `birth_order`, `notes`, `address_line`, `city`, `province`, `country`, `postal_code`, `photo_key`, `created_at`, `updated_at`, `updated_by`, `version` | HERITG's `Person` without `treeId`. `is_deceased` added (HERITG infers it from `death_date`; a death without a known date needs it). `version` for conflicts. |
| `silsilah_relationships` | `id`, `from_person_id`, `to_person_id`, `kind` (`parent`, `partner`, `sibling`), `subtype`, `marriage_date`, `divorce_date`, `created_at`, `updated_at`, `updated_by`, `version` | Both person ids → `silsilah_people` (cascade). A unique index on `(kind, min(from,to), max(from,to))` for symmetric kinds and `(kind, from, to)` for `parent` refuses a duplicate. |
| `silsilah_access` | `user_id` (PK → `users`, cascade), `can_edit`, `person_id` (→ `silsilah_people`, set null, unique) | Edit access and "Ini saya". |
| `silsilah_changes` | `id`, `at`, `user_id`, `user_name`, `action` (`create`, `update`, `delete`, `import`), `entity` (`person`, `relationship`, `tree`), `entity_id`, `summary` | History, written in the same `write(...)` as the change. Not rowless: it is part of the family's record. Pruned to the newest 10,000 rows. |
| `silsilah_meta` | `key`, `value` | `revision`: an integer raised by every write, the client's cache key. The camera position is kept in the browser, not here. |

The tree's title and the default kinship terminology are settings (below), not rows.

### Validation (in `server.ts`, from `shared/`)

As HERITG's `domain.ts` and `DATA_FORMAT.md` section 9:

- `display_name` required, at most 200 characters (HERITG allows 4,096 bytes; shorter here for the UI). Address parts at most 200, notes at most 20,000.
- `birth_date`, `death_date`, `marriage_date`, `divorce_date`: real calendar dates; death not before birth; `divorce_date` only on a former partner or spouse.
- `subtype` must belong to its `kind`: `parent` (`biologicalParent`, `adoptiveParent`, `fosterParent`, `guardian`, `stepParent`), `partner` (`partner`, `spouse`, `formerPartner`, `formerSpouse`), `sibling` (`sibling`, `halfSibling`, `adoptiveSibling`, `fosterSibling`, `stepSibling`).
- No relationship from a person to themselves; no duplicate (same kind, same pair, either order for symmetric kinds).
- A person may not become their own ancestor through biological parent links (HERITG draws cycles with a "repeat" label; refusing them at write time is simpler and catches mistakes). Decided (question 5).
- `birth_order`: 1 to 9,007,199,254,740,991, or null. Duplicates allowed.
- Deleting a person deletes their relationships (cascade); an account linked to them is unlinked. Their photo stays stored while the deletion can be undone.

### Conflicts

Several relatives may edit at once. Every update and delete sends the `version` it read. `server.ts` compares it with the row in the same `write(...)` call (no `await` between): a mismatch answers `409` ("Data ini baru saja diubah oleh {nama}. Muat ulang untuk melihat perubahannya.") and the client refetches. Creating a relationship checks both people still exist. The server never merges.

The editor that got the `409` merges in the form (`shared/mergeForm.ts`): a field the user did not touch takes what the other person saved, a field the user changed stays, and a field both changed is shown with the other value. Nothing is saved until the user presses Simpan again. The person editor and the relationship dialog both do this.

## Brothers and sisters

"Saudara laki-laki" and "Saudara perempuan" mean the same parents (`shared/siblings.ts`, applied by the server in one write):

- When either of the two has biological parents recorded and the other has none that differ, the link is written as parent links: each lacks-a-parent side becomes a child of the other's parents.
- When neither has parents recorded, or their recorded parents differ, a `sibling` link joins the two.
- Adding a father or mother to someone offers, ticked, to record the same parent for the brothers and sisters who have none.
- Already sharing all parents: "Keduanya sudah tercatat bersaudara: orang tuanya sama."

## Photos

- One profile photo per person, as HERITG. The browser crops and shrinks it first (`images.ts`: JPEG, PNG, or WebP in; at most 1024 px, at most 512 KB out).
- Stored in the database, table `silsilah_photos` (`key` `photos/<sha256>.<ext>`, `bytes`, at most 65,536 bytes), migration `silsilah_0005_photos`: identical photos share a row. It is in backups.
- Upload: `POST /api/silsilah/people/:id/photo`, a route with `upload = { maxSize: 100_000 }`. The route checks the type by its first bytes (not the file name) and the size and hashes it; one RPC stores the bytes and sets `photo_key` in the same write.
- Served by `GET /api/silsilah/photos/:key` with a session, `Cache-Control: private, max-age=31536000, immutable` (the key is the hash), `X-Content-Type-Options: nosniff`.
- Undo: the history line of a photo change or a deletion names the old photo (`silsilah_changes.photo_key`), so undoing it gives the photo back. A photo row is deleted when no person shows it and no line that can still be undone names it (also after a line is pruned).
- An export fails, naming the person, when a photo cannot be loaded; it never leaves one out.
- Installs from before 2026-12-24 kept photos in R2. Their keys point to nothing after the update: the photo is uploaded again. The only such install is the team's test.

## Live updates

As the mailbox: the plugin's `fetch` hook accepts the WebSocket that `GET /api/silsilah/live` forwards. `afterWrite` sends `{ type: 'changed', revision }` (no content) to every open socket. The page refetches the tree when its revision is older and keeps the selected person and the camera. Reconnects with backoff. Ping/pong as auto-response set in `init`.

## Loading the tree

- `GET /api/silsilah/tree` returns every person (without notes) and every relationship, plus `revision`. For 5,000 people this is around 1 MB of JSON before compression; the layout runs in a Web Worker, as HERITG's `treePreparation.worker.ts`.
- `If-None-Match` with the revision answers `304`.
- Notes, address, and history of one person come from `GET /api/silsilah/people/:id`.
- The browser keeps the last tree in memory only. Offline reading is a later phase (question 3).

## Pages

The starter's shell (sidebar, top bar, command palette). `/app`:

| Path | Page |
|---|---|
| `/app` | **Pohon**: the canvas, full content area. View switch Focus, Full, Fan (HERITG's three views, `WEB_VIEWS.md`). Selecting a person opens a side panel: photo, name, life dates, kinship term from "me", direct relatives as links, edit buttons (editors). Add a relative from the selected person: parent, partner, child, sibling. Zoom, fit, center, depth controls. A **Tampilan** sheet holds "Ini saya" (pick the person) and the personal kinship terminology. |
| `/app/orang` | **Orang**: the starter's data table. Search by name, filter living or deceased, gender; sort by name, birth date. Click opens the profile. Editors add a person not yet connected. |
| `/app/orang/:id` | **Profil**: all fields, relationships with their subtype and dates, the history of this person, "Lihat di pohon". |
| `/app/riwayat` | **Riwayat**: the change history, newest first, filter by account and action. |
| `/app/impor-ekspor` | **Impor & ekspor**: export `.heritg` (optional password), GEDCOM 7, PNG, SVG, with HERITG's privacy choices (birth dates, relationship dates, photos, ages) and one for notes and addresses (GEDCOM). GEDCOM carries who has died without a date (`DEAT Y`), notes, and the whole address, both ways. Import (admin): `.heritg`, legacy HERITG JSON, GEDCOM, into an empty tree, or replacing the tree after typing the tree's title. |
| `/app/anggota` | **Anggota** (admin): every account, its role, edit access toggle, linked person. Links to the starter's `/admin/users` to create accounts. |

The command palette (`search` in `client.ts`) finds people by name and opens them on the tree.

The public `/` is the starter's home with the tree's title as the app name and a "Masuk" button. Nothing about the family is public.

**File size** (2026-12-24): one limit for export, import, and the ZIP's unpacked size, `MAX_ARCHIVE_BYTES` in `contract.ts`: 3,000 people × (64 KB photo + 16 KB text) = 234 MB. Every tree an import accepts fits, so it can be exported and imported again. A tree with more photos than that says so before any photo is loaded and offers the `.heritg` file without photos. A file above 32 MB may not open in the original HERITG app; the page says so only then.

## Settings (`features/silsilah/settings.ts`)

| Key | Default | Meaning |
|---|---|---|
| `silsilah.title` | "Silsilah Keluarga" | The tree's title: sidebar, home page, export file names. Public (shown on `/`). |
| `silsilah.terminology` | `id` | Default kinship terminology: `id`, `jv-yogyakarta`, `jv-east-java`, `jv-cirebon`, `su-priangan`, `bbc-toba`, `btx-karo`, `btm-mandailing`, `akb-angkola`, `bts-simalungun`, `btd-pakpak`. Each account may pick another in the tree's **Tampilan** sheet (stored in the browser). |
| `silsilah.hideLivingDetails` | off | When on, viewers do not see birth dates and addresses of living people. |

Admin-only, in `/admin/settings`.

## API (all under `/api/silsilah`, session required)

| Method | Path | Purpose | Who |
|---|---|---|---|
| GET | `/tree` | people and relationships, `revision`, `ETag` | all |
| GET | `/people/:id` | one person in full, with relationships and history | all |
| POST | `/people` | create a person, optionally with a relationship to an existing one (one write) | editor |
| PATCH | `/people/:id` | update fields, with `version` | editor |
| DELETE | `/people/:id` | delete, with `version` | editor |
| POST | `/people/:id/photo` | upload (multipart, `file` field) | editor |
| DELETE | `/people/:id/no-photo` | remove the photo (a route file that exports `upload` takes only multipart, so the DELETE has its own path) | editor |
| GET | `/photos/:key` | a photo | all |
| POST | `/relationships` | create | editor |
| PATCH, DELETE | `/relationships/:id` | change subtype or dates, delete, with `version` | editor |
| GET | `/changes?cursor=&user=&action=` | history | all |
| POST | `/import` | records already parsed and validated in the browser; replaces or fills an empty tree, in chunks | admin |
| GET, PATCH | `/access`, `/access/:userId` | accounts with edit access and linked person; change them | admin (a member: their own `person_id`) |
| GET | `/live` | WebSocket | all |
| GET | `/export` | every person with notes, and every relationship, for `.heritg` and GEDCOM files written in the browser | all |

Large imports are sent in chunks of 500 records. The first chunk opens an import (`importId`), the last one commits; chunks are written into staging tables (`rowlessTables`) and moved into the tree in one `write(...)`, so a cut-off import changes nothing. Limits: 3,000 people and 6,000 relationships, shown before a file is chosen; the first chunk carries the size of the whole file, so a larger one is refused before anything is written. Measured rows written at the limit: 72,025 into an empty tree, 81,025 replacing one of the same size, of 100,000 a day on the Free plan. Photos are uploaded one by one after the records. When the estimated rows pass 80,000 (`importRows`), the confirmation says in one sentence that the day's writes may run out, which also stops sign-in until 07.00 WIB.

## Limits on the Free plan

- One Durable Object holds the family; a family of 20,000 people with history is a few tens of MB, well inside it.
- CPU per request is 10 ms on Workers Free: the layout runs in the browser, never on the server. Import validation runs in the browser too; the server re-checks each chunk (simple checks, indexed lookups).
- SQLite takes at most 100 bound parameters per statement: bulk inserts are chunked.
- A photo upload writes 9 rows. An import at the limit with a photo for everyone writes about 99,000 rows into an empty tree and 108,000 replacing one, past a day's 100,000: the records are in, and the page says how many photos failed.
- 3,000 photos of 64 KB are about 200 MB, within the 5 GB of the Free plan.

## Later phases (built after the first version)

- **Offline reading**: a service worker keeps the shell and the last tree, person pages, and photos; read-only offline; sign-out clears them.
- **Public read-only link**: `/s/<token>`, expires (1 to 90 days), revocable by an admin, no notes, addresses, or photos; years only for people who have died. Unless its maker ticks "show the names of the living" (`show_living`, default off, so links made before `silsilah_0006_share_names` are masked), nobody living (not marked deceased, no death date), children included, is named:
  - A living person shows as their tie to someone who has died, in the order child, spouse or partner, parent, sibling, grandchild ("Cucu laki-laki Hartono · masih hidup"), else only "Perempuan", "Laki-laki", or "Anggota keluarga"; equal labels are numbered.
  - Search and order use what is shown, and hidden relatives are not ordered by birth date.
  - A tree title that contains a living person's name is replaced by "Silsilah keluarga".
  - Still visible: the shape of the family, gender words, and a dead person's own name as typed (also if someone typed a relative's name into it).
- **Undo** of one's own latest action, from the history page.
- **Duplicates**: find people with similar names and dates (`/app/duplikat`), and merge them.

Not built: an import cannot be undone; a merge cannot be undone.

## Questions (all decided 2026-11-24, as recommended; 1 and 4 changed on 2026-12-24)

1. **Photos are in the database**, at most 400 px and 64 KB (decision 6; before 2026-12-24 they needed R2).
2. **New members are viewers.** The admin gives edit access one member at a time.
3. **Offline: read-only, in a later phase.** Editing always needs a connection.
4. **No public link in the first version.** Relatives are invited as accounts.
5. **Ancestor cycles are refused at write time** ("Tidak bisa: A adalah keturunan B.").
