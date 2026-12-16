# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist, phase by phase). Spec written 2026-11-18; phases 0–3 built 2026-11-18/19.

## Where things stand

- **Installer release `ruangtim/v0.5.0` (2026-12-17):** `websiap/starterkit`, `usecase/ruangtim`. Includes UX-1
  (`0a373e457b`), UX-2–5 (`5451c0e7c1`) and the starter locale merge (`184686439e`). No Worker deployment.
  Release gates: typecheck, full Worker suite and installer build with `/api/version` smoke test. See `PLAN.md`
  for TC-UX-01–08, benchmark data and outliers. Isolated `.wrangler/state-ux1`
  contains local sample and QA writes; dev, preview and test proxy stopped. No edits to the starter.

- **Sample data (2026-12-12)** is done and pushed:
  "Isi data contoh" on Beranda for the owner of an empty workspace, "Hapus data contoh" from the top-bar badge (SPEC
  "Data contoh", `sample.ts`, `sample.test.ts`). Tests pass, and the whole loop was checked in the browser
  on an empty local workspace (2026-12-13). `.wrangler/state` is back to the UI review's database (CV Maju
  Bersama); the empty one used for the check is kept in `.wrangler/state-sample-check`.
- **UI pass (2026-12-12)** is done and pushed (PLAN.md, "UI pass"): the review against Linear and its fixes. Main
  PRs #14 (starter options `address` and `siteLink`) and #15 (the MCP consent test follows `address`) are merged and
  synced; this project sets `address: 'kamu'` and `siteLink: false`. `bun run check`, `bun run test` (699 passed),
  and `init-project --check` pass; checked in the browser on desktop, at 390px, and in dark mode. Not yet seen in the
  browser: the login page while signed out (covered by tests only). Rooms made before the pass keep their "To Do"
  list; only new rooms get "Antrean".
- Shared UI pieces to reuse: `app/nav.tsx` (`AppLink`, `useAppNavigate`: links across `/app` and `/admin`, which are
  separate bundles), `app/page.tsx` (`Toolbar`, `ArchiveToggle`, `Loading`, width rules in its header), `app/DatePicker.tsx`,
  `StatusIcon`/`stageOf` in `board/BoardTools.tsx`. Create dialogs open from anywhere with a `ruangtim:create` event.
- **Invitation email (2026-12-12)** is committed and pushed on `usecase/ruangtim`. It uses the starter's `mail`
  plugin (main PR #13, merged; Actions merged `main` into this branch). Not yet tried in the browser on ruangtim.
  See "Phase 5: invitation email" below.
- **Phase 3 is done** (see "Phase 3" below), manual pass included, committed (`9ef5322`). With search, `bun run check`
  and `bun run test` (389 passed, 18 skipped) pass.
- **Phases 0–2 are done** (PLAN.md): accounts and roles, rooms and tasks, communication and realtime. Both phase-1
  case studies were run in the browser with three accounts each.
- Confirmed by the user before phase 0: name "Ruang Tim", Worker `ruangtim` (class `RuangtimDb`), upload limit 25 MB.
  R2 on the user's Cloudflare account is still to be checked before the first deploy.
- The branch lives in its own worktree, `/Users/fadlee/Projects/websiap-starterkit-ruangtim` (since 2026-12-12; the
  repository is now `websiap/starterkit`). The main checkout (`/Users/fadlee/Projects/websiap-starterkit`) stays on
  `main`. Never use a bare `git stash` (the stash is shared between worktrees). The user asks for commits and pushes
  explicitly.
- The old worktree, `/Users/fadlee/Projects/fullstack-hono-react-cf-ruangtim`, still holds the local databases named
  below (`.wrangler/state*`); the new worktree starts with none. Copy the one you need into this worktree's
  `.wrangler/` with no dev server running.
- The user often runs several projects at once, so the dev port varies: use the server that serves this worktree, or
  start one on a free port with `bunx vite --port <port> --strictPort`.
- **Release `ruangtim/v0.1.0`** (2026-11-19, asked by the user): phases 0–4 and the PWA; `src/project/installer.json`
  lists it in the installer's catalog. R2 must still be enabled on the account that installs it.
- **Phase 4 is done**, manual pass included (below). **Phase 5: PWA is done** (below, `a675ca0`).
  Direct messages stay private. Open API and Web Push are separate from Instant UX.
- **`main` got two commits for this branch, pushed** (`b33919c`, `2a6d64e`: backups skip FTS5 shadow tables and keep
  virtual tables' rowids), merged here. `check-branches` passed merge, check, and tests on every `usecase/*` branch;
  `installer` and `qris-bridge` fail only the identity step because they already edit a doc from main
  (`docs/decisions/0002-web-installer.md`, `docs/plugins/SPEC.md`), unrelated. Starter changes are made in the main checkout,
  `/Users/fadlee/Projects/websiap-starterkit` (on `main`).
- `usecase/ruangtim` is pushed and tracks `origin/usecase/ruangtim`.
- **Demo data: `bun run seed:demo [base-url]`** (`src/features/ruangtim/seed/demo.mjs`, default
  http://localhost:5173) registers Rina on an EMPTY dev database, names the company, and posts the sample-data route
  with `demo: true`: in `bun run dev` the nine colleagues (`<name>@karyabangun.test`) get the password `Demo-2026!`.
  The content lives in `sample.ts` (no files, no open invitation, check-ins at fixed times).
- The current `.wrangler/state` holds a fresh phase-4 demo (seeded 2026-11-19 10:01 WIB, migration 0006 applied).
  Earlier ones: `.wrangler/state-demo-fase4-awal` (the first phase-4 demo, used while building), `.wrangler/state-demo-fase3`. Older local databases were kept: `.wrangler/state-fase1`
  (phase 1 case study), `.wrangler/state-uji-fase2` (rina/mira/budi@uji.test, `Uji-Fase2-2026`), and
  `.wrangler/state-demo-fase2` (the phase-2 demo).

## Phase 5: invitation email (2026-12-12)

- The user chose their own SMTP server (Mailketing, STARTTLS on 587) over Cloudflare Email Sending, with settings an
  admin edits in the database; the generic part went to `main` as the `mail` plugin (PR #13). A test email from the
  settings page reached Gmail after the sender domain was verified on Mailketing's side (it was queued but not
  delivered before: no SPF/DKIM on the sender domain).
- ruangtim: `invitations.ts` queues an email per new link (`enqueueMail`, ref `ruangtim:invitation:<id>`) in the
  invitation's transaction when the request asks (`sendEmail`) and `mailEnabled`; resend takes `{ sendEmail }` and
  emails the new link. `Invitation.mail` carries the latest email's status; `Me.company.mail` says whether mail is set
  up. The plugin owns the alarm, so `scheduler.runAlarm` calls `deliverDue` and `jobs.scheduleAlarm` also looks at
  `nextMailDue` (no `waitUntil` in the routes: `afterWrite` points the alarm at the new mail).
- UI: "Kirim juga lewat email" (checked by default) in Undang orang, a mail badge on issued links and on Anggota >
  Undangan (title shows the server's error), resend sends `sendEmail: me.company.mail`.
- Tests: `invite-email.test.ts`. Not yet tried in the browser on ruangtim.

## Phase 5: PWA (2026-11-19)

- Details in SPEC "Phase 5" (PWA). Files: `public/sw.js`, `public/icons/` (default icon, SVG sources and PNGs made
  with `rsvg-convert`), `src/project/head.tsx`, `logo.ts`, `app/offline.ts` + `offline-keys.ts`,
  `app/AppIdentity.tsx`, `admin/AppPage.tsx` (`/admin/aplikasi`), routes `manifest.webmanifest.tsx`,
  `public/logo/[file].tsx`, `api/admin/ruangtim/logo/{upload,index}.ts`. Tests: `app-install.test.ts`.
- The user asked for the manifest to be dynamic (name and icon set by an admin) and for the limits to be explained
  where they are edited: they expect it to be set once during setup, before sharing with the team
  (`APP_IDENTITY_NOTE`, also on the company name in Pengaturan and on Beranda's company form).
- A route file that exports `upload` takes only multipart writes, DELETE included: that is why the logo's upload
  and removal are two files.
- Testing offline needs a production build (the worker registers only then). To keep the dev database, build and
  preview with a throwaway copy of `vite.config.ts` whose `cloudflare()` gets `persistState: { path:
  '.wrangler/state-pwa' }` (deleted afterwards). `seed:demo` stops at the backdate step there (dev-only route), after
  people and rooms. CDP's "Offline" emulation leaves `navigator.onLine` true: that is how the "server unreachable"
  path (`keepDataWhenOffline`, banner) was found and fixed.
- Checked in the browser: the logo upload and short name on `/admin/aplikasi` (manifest and `/logo/*` follow; the
  test logo was removed again from the demo database); in the preview, Mira's board and room chat reloaded offline
  with the banner, an offline send kept the text and showed the Indonesian error, logging out emptied IndexedDB and
  the shell cache. Not checked in a browser: Beranda's new setup step, and installing on a real phone.

## Phase 4 so far: search

- Spike (2026-11-19): FTS5 works in Durable Object SQLite (workerd): `unicode61 remove_diacritics 2`, prefix queries,
  `snippet`, `bm25`, trigram, inside `transactionSync`. `pragma_table_list` is allowed and marks shadow tables.
  Backups broke on FTS5 (shadow tables dumped twice; rowids renumbered): fixed on `main` (see above).
- `search-schema.ts`: migration `ruangtim_0005_search` (FTS5 table, backfill, 33 triggers). Never edit it; a change is a
  new migration (drop and recreate triggers there).
- `search.ts`: `ftsQuery` quotes every word as a prefix (operators typed by people mean nothing); candidates (300) by
  `bm25(rt_search, 5.0, 1.0)`, then `targetScope`/`roomScope` per hit; snippet marks are \u0002/\u0003, rendered by
  `Snippet` without HTML. Route `GET /api/ruangtim/search?q=&kind=&room=&limit=`.
- Client: `app/Search.tsx` (SearchBox in the top bar, `/` focuses; page `/app/cari`).

## Phase 3: what was built and decided

- Migration `ruangtim_0004_schedules`: `rt_jobs` (rowless), events with participants and exceptions, check-ins with
  recipients, rounds, and answers, `rt_recurrences`, `rt_calendar_feeds`. Columns beyond SPEC's first draft are in
  SPEC "Communication" and "Tasks" (`reminded_until`, `location`, `next_round_at`, `checkin_id` on answers).
- **Scheduler** (`jobs.ts`, `scheduler.ts`): one row per next run, `(kind, ref_id)` unique; singletons (`ref_id` 0)
  for `due_reminder`, `file_purge`, `retention_sweep`. Writes set their job in the same transaction (`setJob`,
  `pullJob`); `afterWrite` runs `ensureJobs` (rebuilds the table when the `retention_sweep` row is missing: a new or
  restored database), `refreshDueReminders` after writes whose name matches `DATED_WRITES`, then `scheduleAlarm`
  (synchronous; caches the alarm time per storage). The `alarm` hook (`runAlarm`) takes due jobs in batches of 50,
  each in its own `ctx.write` step and transaction, flushes socket changes per step, copies R2 objects (recurring
  card attachments) and deletes purged files between steps. Failures: retry after 1, 5, 30 minutes, then
  `last_error` and skip to the next run (`skipTo`).
- **Fake clock**: `clock.ts` (`clockNow`, `setClock`). Only the scheduler and schedule computations read it; tests
  call `setClock` inside `runInDurableObject` (same isolate) and then `instance.alarm()`. Fake times must be later
  than the real time (tests use a Monday at least two weeks ahead).
- **Recurrence** (`recurrence.ts`, pure, tests in `schedule.test.ts`): wall-clock days in the company time zone;
  weekdays Monday 0 … Sunday 6 (same as `app/format.ts`); a monthly rule on the 31st uses a short month's last day;
  catch-up opens the latest missed run only (`lastCheckinAt`, `lastCardRun`). `ics.ts` writes occurrences one by one
  (no RRULE), folded at 75 octets.
- **Events** (`events.ts`): participants default to the room's members plus the author; secret events are seen by
  participants, author, Pengelolaan. Reminders go to participants (the author too: system notifications have
  `actorId` null and are stored with `summary.system`); an hour-late reminder is skipped. Comments per occurrence via
  `?at=` on `/api/ruangtim/events/:id/comments` (required for a repeating event, ignored otherwise). No cheers or
  "Dilihat oleh" on events (rt_cheers and rt_seen CHECK constraints from 0002 do not list them; comments have both).
- **Check-ins** (`checkins.ts`): a round opens at each scheduled time (one for a missed stretch); answering again edits
  the answer; leaders may delete any answer. Beranda lists the latest round of each check-in I have not answered.
- **Ulangi** (`recurring.ts`): the card is the template (`copyCardInto`, shared with Salin); copies are made by the
  rule's author, never secret, due one period later, `recurrence_id` set; they notify their members (`assigned`,
  shown as "Tugas berulang untukmu"). An archived target list falls back to the board's first open "Biasa" list.
- **Due reminders** (`reminders.ts`): bits 1/2 start (1 day, 1 hour), 4/8 due (1 day, 1 hour), 16 overdue; only the
  latest due reminder of a group is sent; a start already past only sets its bits; an overdue notice more than a day
  late only sets its bit. Date changes clear their group (cards.ts, checklists.ts).
- Notification kinds added: `event`, `event_reminder`, `checkin`, `due` (labels in `contract-comm.ts`, icons in
  `Notifications.tsx`, preferences in Saya pick them up).
- Client: `app/schedule.ts` (keys and hooks), `app/events/` (Calendar, RoomEvents, EventDialog, EventPage, MySchedule,
  DayToggles), `app/checkins/` (RoomCheckins, CheckinDialog, CheckinPage), `card/RepeatDialog.tsx`, Beranda's new rows,
  Ringkasan tiles, + Buat → Jadwal. `live.ts` refetches `/api/ruangtim/events` and `/api/ruangtim/checkins/` on room
  events. `RoomFeature.tsx` (the "segera hadir" room tab) is gone: every room tab is real now.

## Phase 2: what was built and decided

- Migration `ruangtim_0003_communication`: conversations (one per room, made with the room; one per pair), messages,
  reads, posts and recipients, folders, docs and versions, notifications (with `link`).
- `realtime.ts`: writes call `changed(sql, change)`; `logActivity` does it for every activity row (with `item` for
  secret cards/posts/docs and `what` when the target does not say). Changes are kept per `SqlStorage` (a WeakMap) and
  dropped when `asPerson`'s transaction throws; `afterWrite` → `flush` sends `{ t, roomId, what }` etc. only to sockets
  whose user sees the room and the item (secret audience computed at flush), re-checks every session, and closes
  ended ones with 4001. Other plugins' writes (logout, password) trigger a session check. Presence: `ready` lists who
  is online; `presence` on first connect and last close.
- `targets.ts`: one scope per item type (card, checklist item, post, doc, message, comment, file, folder,
  conversation). Comments, cheers, files, and notifications go through it. Direct chats: only their two people
  (Pengelolaan gets 404).
- Comments are generic (`comment-routes.ts`, cards/posts/docs). Cheers moved to `cheers.toggleCheer`. Files: targets
  `card`, `checklist_item`, `post`, `doc`, `folder`, `room` (docs root: `target_type` NULL); chat files through
  `/conversations/:id/files` (keys `conversations/<id>/…` for direct chats). Audio is served inline (voice notes).
- Notifications (`notifications.ts`): never to the actor, only to people who see the target, respecting
  `prefs.muted`; direct messages keep one unread line per conversation; the list hides lines whose item is no longer
  visible; card links are recomputed (cards move rooms). Opening/answering marks them read.
- An announcement counts as finished when `closed_at` is set or `closes_at` has passed (no job needed); recipients
  default to the room's members (never the author). Secret posts: recipients, author, Pengelolaan. Secret docs: author
  and Pengelolaan; only the author makes a doc secret. The secret switch in the edit dialog is hidden: pages use
  `SensitiveDialog`.
- Client: `app/live.ts` (socket, backoff, invalidation by URL prefix, online set, unread count), `app/comm.ts`
  (keys, hooks, `useUnread`), `app/chat/` (ChatView, Pesan, room chat, Jadikan tugas), `app/posts/`, `app/docs/`,
  `Notifications.tsx` (bell and `/app/notifikasi`), Beranda's new lines, Ringkasan tiles, text size and notification
  preferences in Saya. Since UX-1, `app/write.ts` and `app/live.ts` use the same targeted refresh queue for routine
  writes and socket events. `quietPost` uses it for automatic read marks. Starter `request()` remains broad.

## Phase 1: what was built and decided

- Server files: `scope.ts` (room and card scope: my effective role, `canEdit`, `canMove`; anything invisible is 404;
  `asPerson` wraps a transaction), `boards.ts` (positions in SQL, board read, lists, labels, archives), `cards.ts`,
  `checklists.ts`, `comments.ts`, `cheers.ts`, `files.ts`, `home.ts` (my open work), `activity.ts`. Pure:
  `positions.ts`, `richtext.ts`, `contract-tasks.ts` (types, templates, parsers), all unit-tested in `pure.test.ts`.
- Migration `ruangtim_0002_tasks` creates every table phase 1 uses (boards, lists, cards and their members and
  labels, checklists, items, card moves, files, comments, mentions, cheers, seen, activity) and a board for HQ.
- **"Own" for a card means its creator or one of its members**: both may edit it, attach files, and move it. Leaders
  of the room (Kontributor and up) edit every card. A member of a checklist item may tick it.
- **A returned `Failure` does not roll back `transactionSync`**: every write checks everything before its first
  statement (see `changeCard`).
- Secret cards: making one secret needs being a member of it (or Pengelolaan); a member cannot leave a secret card's
  members and lose sight of it. Copies are never secret.
- Moving across rooms needs edit rights on the card and create rights in the target room; labels are kept by name,
  members only if they belong to the target room. Files keep their R2 key (its room part then names the old room).
- Room roles: nobody gives or takes a role above their own (`canSetRoomRole`); overrides never apply to Super User
  and Administrator; everyone may leave a room; nobody leaves HQ.
- Setup's work styles (`WORK_STYLES` in `contract-tasks.ts`) make one room each with its template; the first one gets
  two example cards labelled "Contoh", due in 2 and 4 days. The setup checklist has three steps (company, work
  styles, invite); logo and Pertanyaan join with their phases.
- Files: `uploads.ts` (Worker side) stores under `rooms/<roomId>/<random>/<name>`, checks image types against their
  bytes, and serves through `GET /api/ruangtim/files/:id` (inline only for PNG, JPEG, GIF, WebP, and PDF, with
  `Content-Security-Policy: sandbox`; `?unduh=1` downloads). Deleting is soft; the purge comes with the scheduler.
- Dates are entered and shown in the company's time zone (`app/format.ts`: `toInputValue`, `fromInputValue`,
  `dayKey`, `dueState`), not the browser's.
- `GET /api/ruangtim/people` lists active colleagues (names, roles) for pickers; members may read it.
- UI: `app/RoomWorkspace.tsx` frames every room page (tabs are routes: `/app/ruang/:id/tugas`, `/pengaturan`, and
  placeholders for the later features); `app/RoomTasks.tsx` with `board/` (views, tools, tile) and `card/` (sheet,
  parts, move and copy). The sheet is a fixed side panel (not a modal) and is lazy-loaded with TipTap, which keeps
  the shared Shell chunk small. Phones open the List view by default.
- Layout fixes: `SidebarInset` needs `min-w-0`, or a wide board stretches the whole page.

## Phase 0: what was built and decided

- `src/features/ruangtim/`: `access.ts` (pure; every role check goes through it), `contract.ts` (types, limits,
  input parsing), `person.ts` (`personOf`: the session's user as a company member, read in the same synchronous block
  as the write), `members.ts` (me, prefs, company setup, Anggota), `invitations.ts`, `rooms.ts` (HQ, visibility,
  `joinRoom`), `tokens.ts` (link tokens hashed with SHA-256, temporary passwords), `http.ts` (route helpers).
- Routes pass `c.get('user').id` (the starter checked the session) as `userId` to every RPC method; the server reads
  the company role from `rt_members` itself. Pengelolaan's API sits under `/api/admin/ruangtim/` (starter role
  `admin` = Super User and Administrator); invitations under `/api/ruangtim/invitations` because Managers invite too.
- **The Super User is made by `afterWrite`** after the starter's `register` (first account from `/setup`), inside
  the same write lock: `members.ensureOwner`. No starter change was needed.
- Joining (`POST /api/ruangtim/gabung/<token>`, public) creates the account; the page then signs in through
  `/api/auth/login` (the starter's session code is not exported). An email that already has an account is skipped
  when inviting and refused (409) when joining: one company per Worker, so it is already a member.
- Inviting the same email again revokes the earlier open invitation. Resend issues a new token (the old link stops
  working) and a new expiry (`ruangtim.inviteDays`, default 7).
- Password reset gives a 12-character temporary password shown once; the person must change it at the next sign-in.
- `/api/admin/users` (GET) answers with Anggota's list, because the shared `tests/authz.test.ts` needs it; its other
  methods and `/api/admin/users/:id` and `/stats` are off (`replace`).
- `src/project/testing.ts`: `addAccount` invites and joins (two writes; the invitation's response is returned when it
  fails, so the lock tests still see a 503).
- Company name = the starter's `site.title` (relabelled "Nama perusahaan"); the setup card on Beranda writes it and
  `ruangtim.timeZone` and renames HQ. Settings: `ruangtim.timeZone` (public), `ruangtim.inviteDays`,
  `ruangtim.maxUploadMb` (used from phase 1).
- `/app` is the plugin's own layout (`app/Layout.tsx`); `/admin` keeps the starter's layout and opens on Anggota.
  The search box and bell are disabled placeholders; + Buat has "Undang orang" (and `N`) for leaders.
- Helpers for later phases: `app/feedback.tsx` (`undoToast`, `SensitiveDialog`, `Tip`/`useTip`), `app/me.ts`
  (`useMe`, `usePrefs`), `app/people.tsx` (avatars, role badges), `app/format.ts`.
- Placeholder pages ("Segera hadir"): Tugas Saya, Pesan, Jadwal Saya, Laporan, Aktivitas, and the room's tabs.
- Deferred: `head.tsx` + `theme.css` (the starter's green theme stays until a visual direction is chosen).

## Phase 4 manual pass (2026-11-19)

- Fresh `bun run seed:demo`: Laporan Kinerja's team table (30 hari terakhir, as Rina) matched the seeder's printed
  table for all ten people, counts and scores.
- Checked: Aktivitas (check-in history over three weeks), Rina's and Mira's Beranda (team overdue, plan), the review
  card and the Monday plan with `Date.now` faked in the browser, "Peran khusus" from the menus of a post, an event, a
  check-in, and a doc (Mira), Budi on a phone (Beranda, Saya → Rapor saya, Aktivitas refused, Quick create from the
  bottom +), the access dialog as Budi (Kontributor in Bu Sari by room override: may set roles) and Yusuf (Anggota:
  read only).
- Fixed during the pass: Super User and Administrator now lead every non-HQ room for the plan and team overdue (Rina
  is only in HQ in the demo and saw nothing); Quick create opened from the + menu put the focus on the kind switch, so
  typing went nowhere (now `onOpenAutoFocus` focuses the name box).
- Demo artifact, not a bug: backdated check-in rounds are older than their check-in's creation (made today).

## Phase 4 so far: Quick create's free text

- `quickparse.ts` (pure, rules in SPEC "Quick create"): `quickParse(text, { today, now, people, labels }, dismissed)`
  answers tokens (date, time, member, label; each with a `key` for dismissing), the cleaned name, `due`, `memberIds`,
  and labels (new ones with `id` null). Tests: `quickparse.test.ts`.
- `app/QuickCreate.tsx`: parses as you type (the room's members and the board's labels), `Chip`s with dismiss/restore,
  "Nama: …" preview; on saving, new labels are created (gray) before the card, members are merged with the picker's,
  and the Tenggat field wins over the text.
- Checked in the browser as Mira: "Kirim RAB ke Bu Sari besok 17.00 @koko #RAB #Darurat" made the card with the
  cleaned name, due tomorrow 17.00 WIB, Koko, and two new labels (the test card was archived and the labels deleted).

## Phase 4 so far: a leader's week

- `home.ts`: `ledRooms` (non-HQ rooms I am in where my effective role passes `report.others`), `teamOverdue` (in
  `homeFeed` as `teamOverdue`), `weekPlan` (route `GET /api/ruangtim/home/week`, leaders only). Types in
  contract-comm.ts (`TeamCard`, `WeekPlan`).
- `app/rhythm.ts` `rhythmOf` (Monday: plan; Friday from 12.00: review). Beranda: `TeamOverdueRow` first in the list
  (unfolds in place), `WeekPlanCard` (Mondays, or "Rencana minggu ini" at the bottom; "Buat tugas" opens Quick create
  with the room and the person set: new `memberIds` prop), `ReviewCard`, and "Laporan minggu ini".
- "Tindak lanjuti": report rows and Penghambat set `?kartu=&komentar=1`; `CardSheet` takes `focusComment`, passed to
  `Comments` `focus` (the composer's `autoFocus`). Tests: `rhythm.test.ts`.
- Checked in the browser as Mira (Thursday, so the plan was opened from the button): plan, team overdue, Buat tugas,
  Tindak lanjuti. The review card was not seen (not Friday); `rhythmOf` is unit-tested.

## Phase 4 so far: item overrides

- SPEC "Item overrides" (under "Three layers"): a role for one person on one card, post, event, check-in, or doc.
  Decided: it changes what they may **do**, never what they **see**, so search, Aktivitas, reports, and notifications
  needed no change (the handoff's earlier note about `visibleCardSql` no longer applies).
- Migration `ruangtim_0006_item_access` (`rt_item_access`, WITHOUT ROWID, PK type/id/user). `scope.ts` `itemRoom`
  returns the room with `role` replaced by the item override; `cardScope` and `postScope`/`docScope`/`eventScope`/
  `checkinScope` (targets.ts) use it, so every existing check on the item (edit, move, others' comments and answers,
  files) follows it without further edits.
- `item-access.ts`: `itemAccess` (room members who see the item, their room role, override, effective role, and
  `choices` I may set), `setItemAccess` (activity `<type>.access`), `dropRoomItemAccess` (rooms.ts, when someone
  leaves), `keepCardAccessIn` (cards.ts, cross-room move). Rule: `canSetItemRole` in access.ts (room-role limits,
  judged against the role the person ends up with). Types: `contract-access.ts` (`AccessItem` lives there).
- Route `GET/PUT /api/ruangtim/access/:type/:id`. UI: `app/ItemAccess.tsx` dialog; "Peran khusus" next to Akses in
  the card sheet and in the menus of posts, events, check-ins, docs. Tests: `item-access.test.ts`.

## Phase 4 so far: Aktivitas

- `contract-activity.ts` (pure): features (action prefixes), query parsing (cursor `before=<at>-<id>`), and
  `describeActivity` (one sentence per action: verb, object, rest). A new action needs a case there, or it shows its
  raw name.
- `activity.ts`: `activityFeed` reads `rt_activity` newest first by `created_at, id` (ordering by id alone put the
  backdated demo history on top), in batches of 200, checking each row with `targetScope` of its item (`itemOf`:
  checklist → its card, file → what it was on, deleted files included) until 50 lines or 2000 rows scanned.
  `activityOptions` (people, rooms). Leaders only (403 otherwise). Setting `ruangtim.activityDays`; `sweep` in
  scheduler.ts deletes older rows.
- Routes `GET /api/ruangtim/activity` and `/activity/options`; page `app/Aktivitas.tsx` (filters in the URL:
  `periode`, `dari`/`sampai`, `fitur`, `ruang`, `orang`; `useInfiniteQuery`). Tests: `activity.test.ts`.
- Checked in the browser on the demo as Rina: today's lines, "Minggu lalu" + Tugas spread over the week, a card
  opening in the sheet, and the second page.

## Phase 4 so far: report rules and API

- SPEC "Laporan Kinerja" now defines everything precisely (which cards, statuses judged at the cut-off = period end or
  now, score, Saran, Penghambat, chart, who sees whom). Decisions taken there: cards in archived rooms and lists count,
  archived cards do not; only cards the viewer may open count; a Manager sees people of their non-HQ rooms.
- `reports.ts` (pure): `periodOf` (whole days in the company zone, `from`/`to` included), `statusOf`, `countsOf`,
  `scoreOf`, `ratingOf`, `adviceOf`, `blockersOf`, `chartOf` (day or Monday-week bars up to the cut-off).
  `report-data.ts` (server): `reportablePeople`, one query for the cards of several owners (`owners` CTE: members,
  else creator), `personReport`, `teamReport`. Types and query parsing: `contract-reports.ts`.
- Routes: `GET /api/ruangtim/reports?from=&to=&person=&room=&chart=day|week`, `/reports/team` (leaders, 403
  otherwise), `/reports/options` (people, rooms, `team`). Tests: `reports.test.ts`.
- Checked on the seeded demo as Rina, period = the last 30 days (today included): `/reports/team` matched the
  seeder's table after the seeder was changed to whole days (it had used now − 30×24 h, which counted one more
  Selesai for Budi). Re-seed to see the corrected table.
- Page `/app/laporan` (`app/reports/Laporan.tsx`): tabs Per orang / Tim / Bandingkan (leaders; members get "Rapor
  saya", linked from Saya), every choice in the URL (`periode`, `dari`/`sampai` for "Pilih tanggal", `grafik=mingguan`,
  `ruang`, `orang`, `banding`, `tampilan`, `status`, `urut`); a person the viewer may not see falls back to themselves.
  Tiles filter the card table; Penghambat and rows open the card sheet in place (`?kartu=`, as Tugas Saya), ready for
  "Tindak lanjuti". Two starter `BarChart`s (Selesai, Jadi terlambat; colored through `[&_rect]:fill-…`), container
  queries (`@container`) so the summary and charts fit beside the sheet and in Bandingkan. `periods.ts` (presets,
  tested), `csv.ts` (BOM, quoting, tested; plugin-local for now: move to `src/ui` on `main` if another usecase needs it).
- Checked in the browser on the demo: Rina's team table and Budi's report match `/reports/team`; Bandingkan, the card
  sheet from a row, and Budi on a phone (Rapor saya; a link to someone else's report shows his own).

## Phase 4 so far: a month of demo history

- Dev-only route `POST /api/admin/ruangtim/dev/backdate` (`dev.ts`, RPC `ruangtimDevBackdate`, a `write`): sets the
  times of a card's move rows (the first is its creation; `created_at`, `moved_at`, `complete_set_at` follow, and the
  activity and notifications with the same time and actor move along), ticked checklist items, comments, and adds past
  check-in rounds with plain-text answers. Answers 404 when `import.meta.env.DEV` is false (route and RPC; the code
  stays in the production bundle but is inert), to anyone but Super User/Administrator, and 409 once the company's
  oldest member joined more than a day ago. Past rounds must be newer than the check-in's existing rounds (rounds are
  read in id order), so the seeder adds them right after creating the check-ins. Tests: `dev.test.ts`.
- `seed/demo.mjs`: every card goes into `history`; `timesOf` spreads its moves from `since` to `moved` (defaults
  from the due date; `late: n` finishes n days after it, `now: true` leaves it as made, used for the recurring
  templates); 25 more cards over the last 34 days (`PAST`: on time, late, open, cancelled); three weeks of daily
  check-in rounds and two weeks of the field check-in. It prints the expected Laporan Kinerja numbers for the last 30
  days per person (SPEC statuses; a card counts for its members, else its creator; Batal/Ditolak not scored). The
  printed table was checked against SQL on the seeded database: identical.
- Decided while doing it (write into SPEC with `reports.ts`): cards in archived rooms still count (history), archived
  cards do not.

## Next

[Instant UX](PLAN.md#instant-ux) has no remaining implementation steps. Before a separately authorized deployment, review
`ruangtim_0008_send_ids` (nullable sender IDs and unique indexes). No offline write queue. `app/task-edits.ts`
projects pending changes; `app/send-store.ts` retains retries only in memory. `app/navigation.ts` holds per-room
continuity. Keep access and session resets in `app/offline.ts` in sync with any future local state.

## What the product is

A virtual office for one company per Worker, modelled on Cicle (cicle.app): rooms (HQ, Tim, Proyek) with Tugas
(Kanban, List, Kalender, Tabel), Chat Grup, Pengumuman, Jadwal, Pertanyaan (recurring check-ins), and Dokumen & File;
direct messages; Laporan Kinerja; Aktivitas; five roles with overrides per room and per item. The spec is complete
for phases 0–5; read it before starting, it is the source of truth.

## How the spec was made (sources)

- **Hands-on exploration of Cicle** on 18 November 2026 with a dummy company ("Eksplorasi Fitur Test") in the
  user's own Cicle account, through ego-browser. The findings report, with text mock-ups, is
  `~/cicle-report/laporan-eksplorasi-cicle.md` on the user's machine (outside the repository). It lists the UX
  problems we decided to avoid (deep navigation, features hidden behind "3 lagi…", tours on every visit, one-click
  secret toggles).
- **Official tutorial transcripts** (YouTube playlist "Tutorial Cicle"): Demo Best Practice, Firma Arsitektur, Yayasan
  NGO, Tugas Berulang. They gave the five roles and three access layers, the room kinds, the "discuss where the work
  is" principle, Cheers, recurring cards, and the two case studies used as phase-1 acceptance tests. Copies were in a
  session scratchpad that may be gone; the YouTube videos are the source.
- **Cicle's API schemas** (api-docs.cicle.app; `https://api-docs.cicle.app/llms.txt` lists every page as Markdown):
  Company, Team, List, Card, Label, Checklist, Checklist Item, Attachment, Comment, Discussion, Cheer. The table
  design follows their data model ("Alignment with Cicle's data model" in SPEC.md). The API itself is **not** copied.

## Decisions taken with the user

- Build it on this starter as a `usecase/*` branch, **single tenant** (one company per Worker), installable through
  the web installer.
- A complete spec covering every phase, written before any code.
- The database structure follows Cicle's published schemas (data model only; API compatibility is not a goal).
- The UX principles and key flows now in SPEC.md ("UX principles", "Key flows"): two clicks to anything, Beranda as
  "Perlu perhatianmu", chat → task, Quick create, card sheet beside the board, undo over confirm, tips once, phone
  first for members, the leader's weekly rhythm.
- Dummy data is fine when testing against Cicle; the user does not want real data there.

Decided by us in the spec (the user saw them in summaries and did not object; still worth confirming once):

- Working name "Ruang Tim", Worker `ruangtim`, one plugin `src/features/ruangtim/`, RPC prefix `ruangtim`, tables
  `rt_*`, migrations `ruangtim_NNNN_*`.
- Sign in by email, password ≥ 8 characters, invitation links instead of email until phase 5, public signup hidden.
- Starter role is derived: `admin` for Super User and Administrator, `member` for the rest. Cicle's API calls the
  fourth role "SPV"; we treat it as Kontributor (`contributor`), an assumption.
- Rich text is TipTap JSON validated on the server; never raw HTML.
- Files in R2 (`FILES`), default limit 25 MB.
- Direct messages are private, even from Administrators.
- Laporan Kinerja's score uses our own formula (Cicle does not publish theirs).
- WebSocket hooks never write; sockets receive change events only, never content.
- The plugin owns the Durable Object alarm; all background work goes through `rt_jobs`.
- FTS5 in Durable Object SQLite is unverified: phase 4 starts with a spike, `LIKE` is the fallback.

## Open questions (ask the user)

1. Answered 2026-11-19: Administrators do not read direct messages.
2. Answered 2026-12-12: invitation email uses the company's SMTP server.
3. R2 must be enabled on the user's Cloudflare account before the first deploy (as for `usecase/event`).

## Patterns to copy from other branches (read them with `git show <branch>:<path>`)

| Need | Where |
|---|---|
| WebSocket accept, session check, notify after writes | `usecase/catatbareng`: `src/features/catatbareng/realtime.ts`, `plugin.ts` (`fetch`, `webSocket*`, `afterWrite`), `expenses-realtime.test.ts` |
| Alarm scheduler, per-step lock, `serverApi` | `usecase/qris-bridge`: `src/features/gb/plugin.ts`, `bridge.ts`, `live/` |
| Sign in by email, activation links, `replace` of the users page | `usecase/ulaslink`: `src/features/ulaslink/` (`activate.tsx`, `routes/api/auth/activate.ts`) and its `src/project/config.ts` |
| R2 uploads, images, `upload` routes, dashboards, BarChart, a workspace with second-level navigation | `usecase/event`: `src/features/event/` (`media.ts`, `design.ts`, `app/EventWorkspace.tsx`, `reports.ts`) |
| Area `layout` replacement, `starterStylesheet`, `userDeleted` | `usecase/ai-agent-meal-helper` |
| Offline mode and browser hooks (`start`, `offlineUser`) | `usecase/catatbareng` |
| Spec, plan, and handoff style | `usecase/event`: `docs/event/` |

## Gotchas specific to this project

- `layout` replaces the whole `/app` area; the admin pages under "Pengelolaan" keep the starter's look. Only one
  enabled client may set `layout` per area.
- `rt_members.role` and `users.role` must change in the same synchronous block; `owner` is unique (partial index).
- `complete_type` on a card is copied from its list when it enters the list; reports read the card, not the list.
- Checklist counts are cached on cards and checklists: every checklist write updates them in the same transaction.
- Deleting a comment deletes its replies, their cheers, and its attachments.
- Do not leak content over sockets: send `{ t, roomId, what }` events only to users who can see the room or item.
- Never call `ctx.write` inside a `write(...)` method (the alarm and `steps` take the lock per step).
- A write that creates or changes a scheduled thing must set its job in the same transaction (`setJob`); otherwise
  nothing runs until the next `ensureJobs` rebuild, which only happens when the table is empty.
- `afterWrite` runs for every plugin's writes: keep what it does there cheap (one indexed lookup when nothing changed).
- Miniflare fires real alarms in tests and in dev: a job due "now" (an announcement closing in the past) runs on its
  own. Fake-clock tests use times in the future so real alarms stay out of the way.
- Phone widths matter from phase 0: every member action must work without drag and drop.
- React components go under `app/` or `admin/` of the plugin: the starter's Tailwind sources scan only those folders
  (and `routes/app`, `routes/admin`). A bundle entry outside them (`gabung.tsx`) only imports from `app/`.
- In zsh scripts, never name a variable `path` (it is tied to `PATH`).
- Tailwind scans only `.tsx` under `app/` and `admin/`: class names in a `.ts` file are not generated (colors live in
  `app/styles.tsx`).
- The card sheet listens to Escape and ↑/↓ on `window`: ignore events whose default a popover, menu, or TipTap
  already prevented.
- Browser tests: dnd-kit needs pointer events (the CLI's `drag` sends HTML5 drag events); the toast's "Urungkan"
  lasts 8 seconds, so click it in the same script as the action.
