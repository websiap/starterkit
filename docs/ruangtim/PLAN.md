# Ruang Tim: plan

Build log and checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests
pass (`bun run check`, `bun run test`). Each phase ends with a note in `HANDOFF.md` (what was built, what was
decided, what is next).

Status: phase 0 done 2026-11-18; phase 1 done 2026-11-19; phase 2 done 2026-11-19; phase 3 done 2026-11-19 (see HANDOFF.md).
Phase 4 done, manual pass included (2026-11-19). Phase 5: PWA done; invitation email built 2026-12-12 on the starter's
`mail` plugin (own SMTP server).

 **[Instant UX](#instant-ux) complete** (2026-12-17), including the create follow-up below. Installer version `ruangtim/v0.6.3`. See results below for timing variation and checks.

## Phase 0: project and accounts

- [x] `bun run init-project ruangtim --app-name "Ruang Tim"`; `bun run init-project --check` passes
- [x] `src/project/config.ts`: combined areas, `home` and `notes` disabled, `login: 'email'`, `passwordMinLength: 8`,
      `roleLabels`, `replace` for the users page and routes
- [x] `src/project/settings.overrides.ts` (signup hidden, `site.title` relabelled "Nama perusahaan"), `env.d.ts`
- [ ] `head.tsx` + `theme.css`: deferred; the starter's theme is kept until there is a visual direction
- [x] `AGENTS.project.md` (domain terms, decisions)
- [x] R2 bucket `FILES` in `wrangler.jsonc`
- [x] Migration `ruangtim_0001_accounts`: `users.email`, `rt_members`, `rt_rooms` (+ HQ row), `rt_room_members`,
      `rt_invitations`, `rt_user_prefs`
- [x] Setup: first account becomes owner, joins HQ; company name and time zone settings
- [x] `access.ts`: `effectiveRole`, `can(action)`, the full matrix with unit tests
- [x] `/app` layout shell: sidebar (favorite and recent rooms, leader and admin groups), phone bottom navigation,
      top bar (search box, bell, + Buat). Search and bell are disabled placeholders; the socket indicator comes with
      phase 2
- [x] Helpers: tips seen once per user, undo toast, sensitive-action dialog
- [x] Anggota page: list, change role (keeps `users.role` in step), deactivate, remove, reset password, transfer
      Super User
- [x] Invitations: create (≤ 15 emails, role, rooms), per-person "Kirim lewat WhatsApp", "Salin pesan grup", revoke,
      resend, expiry
- [x] `/gabung/<token>`: new account (an existing email is told to sign in), lands in the invitation's first room with
      the welcome card
- [x] `src/project/testing.ts` so the shared starter tests pass
- [x] Manual pass: owner set up the company, invited two people by link, one joined on a phone width and landed in HQ
      with the welcome card; the owner changed a role on Anggota. Manager joining is covered by the API tests.

## Phase 1: rooms and tasks

- [x] Rooms: list with tabs, search, sort, favorites; create with templates; settings (features, default tab,
      rename, archive, restore); members and room roles; Akses panel; feature tabs. Unread dots wait for chat and
      announcements (phase 2)
- [x] Owner setup template step ("Tim kamu kerja seperti apa?") and the dismissible setup checklist
- [x] Lists: create, rename, kind, reorder, archive, restore, archive all cards
- [x] Boards (one per room), labels per board (created inline from the card)
- [x] Cards: quick create; sheet; members; labels; start and due dates; workload; description (TipTap JSON +
      validation); checklists and items (members, dates, attachments, reorder, move, copy) with cached counts; cover;
      comments with one level of replies and mentions; cheers on cards, comments, replies, attachments; "Dilihat oleh"
- [x] Move within a room and across rooms (what is kept and dropped); copy with options; secret with confirmation;
      archive and restore; archive pages with search
- [x] Views: Kanban drag and drop, List, Tabel, Kalender; filter dialog; view in the URL
- [x] Files: upload routes, R2 keys, authenticated download, image preview, size setting
- [x] Card sheet beside the board (`?kartu=`, ↑/↓), status dropdown, full screen on phones
- [x] Undo toasts (archive, move within a room); confirmation for sensitive actions
- [x] Quick create dialog (tasks, explicit fields, remembers the last room and list)
- [x] Tugas Saya (list and calendar, checklist items as rows)
- [x] Beranda "Perlu perhatianmu" (`home.ts`): overdue and due-today sources, "Semua beres" state
- [x] Activity rows for every write of this phase
- [x] Access tests for every route with owner, manager, contributor, member, and a removed account
- [x] Manual pass (2026-11-19), both case studies with three accounts each:
      - Architecture firm: Super User (setup, renames the project room, adds the Manager), Manager on desktop
        (adds the member, quick add, label made inline, notes, due date, checklist, moves the card stage by stage,
        cheers, copy for the next client, archive with undo), member on a phone (Tugas Saya, photo upload, ticks
        his item, comment with a mention, status menu; another person's card is read-only, its PATCH answers 403).
      - Foundation: Super User (setup with "Program / donor" and "Persetujuan", adds people), Kontributor on
        desktop (no room creation or invitations, archives all cards of a list, Quick create twice, secret card
        with confirmation, move to the approval room with the dropped label and member listed, reply to a
        comment), member on a phone (sees neither the secret card nor the approval room: 404; attaches the receipt
        to her checklist item), Super User (sees the secret card, Tabel with a label filter, Kalender drag keeps
        the time of day in WITA)

## Phase 2: communication and realtime

- [x] WebSocket route, `fetch` hook, tags per user, auto-pong, reconnect with backoff
- [x] `afterWrite` events filtered by visibility; presence
- [x] Chat Grup: text, replies, files, voice notes, edit, delete, cheers, read state, unread counts, paging
- [x] Pesan pribadi: conversation list, new conversation, same message features
- [x] Pengumuman: create, recipients, auto-close (computed from `closes_at`; the job comes with phase 3), comments, read by
- [x] Dokumen & File: folders, documents with versions, files, previews
- [x] Notifications: bell, page, mark read, per-kind preferences
- [x] "Jadikan tugas" and "Jadikan pengumuman" from messages (system line, link back, `source_message_id`)
- [x] Quick create for announcements and documents
- [x] Ringkasan page; Beranda sources: mentions and replies (inline Balas), unread announcements (inline 👍), unread
      chats; "Tandai semua selesai"
- [x] Realtime tests: no event leaks to a socket whose user cannot see the item
- [x] Manual pass (2026-11-19): Mira in Chrome, Budi through the API as the second client: chat replies with
      mentions and "Dibaca 1", card created and moved, direct message and announcement badges, bell count, Beranda
      👍, opening a chat marks it read, "Jadikan tugas" with its system line, document versions, phone width

## Phase 3: schedules and automation

- [x] `rt_jobs` (rowless, rebuilt by `ensureJobs` after a restore), `scheduleAlarm()`, alarm with batches of 50, one
      locked step per job, retries (1, 5, 30 min) then skip to the next run, catch-up of missed runs once
- [x] Jadwal: events, repeats (daily, weekly on days, monthly; until a day or a count), cancelled occurrences,
      participants, reminders (N minutes before and at the start), comments per occurrence; month and agenda views;
      Jadwal Saya
- [x] ICS feed with rotatable token (`/cal/<token>.ics`, shown once, "Buat tautan baru", "Matikan")
- [x] Pertanyaan: check-ins, rounds, answers (rich text, attachments, cheers, comments), round notifications, pause
      and resume, archive, secret
- [x] Recurring cards (Ulangi): target list, daily / weekly on days / monthly on a day, time, start and end, name
      suffix (none, date, week, sequence), copy options; "Dibuat dari tugas berulang" on the copies
- [x] Due-date reminders (start and due: 1 day, 1 hour; overdue once), announcement auto-close as a job, file purge
      (R2 after 7 days), retention sweep (notifications 90 days, document versions 30 days)
- [x] Quick create for events (+ Buat → Jadwal, and the kind switch); Beranda sources: open check-in rounds (inline
      Jawab), today's events (with "Gabung" for a meeting link), event invitations; Ringkasan tiles for both
- [x] Fake-clock tests (`clock.ts`, `schedule-api.test.ts`); jobs wait for a backup holding the lock
- [x] Manual pass (2026-11-19): `bun run seed:demo` on a fresh database; the dev server's alarm opened the daily
      check-in's first round two minutes after seeding. Lestari (member, desktop) answered inline on Beranda, saw the
      round page; Mira (manager) opened Ulangi on a card, made a weekly event from + Buat (shown at once in Jadwal
      Saya); room Jadwal (month) and Pertanyaan on a phone width. The simulated week (weekday rounds, daily cards, a
      missed week) runs in the fake-clock tests.

## Phase 4: reports, activity, access, search

- [x] `reports.ts` classification and score with unit tests; API (`report-data.ts`: options, person, team)
- [x] Laporan Kinerja: person, team, comparison, Rapor saya, CSV
- [x] Aktivitas page with filters; retention setting swept daily
- [x] Item-level access overrides and their UI (`ruangtim_0006_item_access`)
- [x] Search spike (FTS5 works in DO SQLite; backups needed a `main` fix: shadow tables skipped, rowid kept); index
      kept by triggers (`ruangtim_0005_search`); top-bar box (`/`) and `/app/cari` with kind and room filters
- [x] Leader rhythm: Rencana minggu ini (Mondays), Tinjau minggu ini (Fridays), Tindak lanjuti from report rows
- [x] `quickparse.ts` (Indonesian dates and times, `@name`, `#label`) with unit tests; chips in Quick create
- [x] Manual pass: fresh `seed:demo`; Laporan's team table matched the seeder's numbers for all ten people; Rina,
      Mira, Budi, Yusuf on desktop and phone (Aktivitas, Peran khusus on every item kind, Beranda's plan and review
      with a simulated Monday and Friday, Quick create chips)
- [x] `bun run seed:demo` with a month of demo data (dev-only backdate route, `dev.ts`); it prints the expected report values
- [x] Report values checked by hand against the seeder's table (API and page, as Rina and Budi)

## Phase 5: integrations

- [ ] Open API: keys (company and user), scopes, hashing, rate limit tiers, endpoints, docs page
- [x] Invitation email through the starter's `mail` plugin (SMTP set in Pengaturan > Email): "Kirim juga lewat email"
      when inviting, resend emails the new link, status badge per invitation, delivery by the plugin's alarm
      (`invite-email.test.ts`)
- [ ] More email: daily digest, check-in rounds, unsubscribe per kind
- [ ] Web Push: VAPID settings, service worker, RFC 8291 encryption, quiet hours
- [x] PWA: install (dynamic manifest, company logo and short name), offline read of the last boards and chats;
      checked in a production preview (offline reload of a board and a chat, an offline send refused, logout clears)
- [x] `src/project/installer.json`, release tag `ruangtim/v0.1.0` (2026-11-19, phases 0–4 and the PWA; the user chose
      0.1.0). A later tag follows the open API and Web Push
 - [x] `ruangtim/v0.5.0`: Instant UX 1–5 and the sender-ID migration. No Worker deployment.
 - [x] `ruangtim/v0.6.0`: Instant create follow-up (create receipts, pending rows, retry-safe dialogs and uploads) plus the starter merge for PR #27. No Worker deployment.
 - [x] `ruangtim/v0.6.1`: pending status inline with animated dots, and new labels shown on the card at once. No Worker deployment.
 - [x] `ruangtim/v0.6.2`: label management card in Pengaturan ruang (rename, recolor, delete). No Worker deployment.
 - [x] `ruangtim/v0.6.3`: "Terakhir dibuka" keeps its order when a room is clicked, and favorites no longer use up its places. No Worker deployment.
 - [ ] Manual pass: n8n creates a card through the API; invitation email arrives; push for a mention

## UI pass (2026-12-12, benchmark Linear)

- [x] One shell for `/app` and `/admin` (`client.layout`), one ⌘K (pages, create commands, search), `/` and `n` keys
- [x] Shared look: page widths, `Toolbar`/`ArchiveToggle`/`Loading` (`app/page.tsx`), `EmptyState` everywhere,
      status icons by stage, avatar dark tints, due chips colored only when urgent
- [x] Room header in one row, active tab scrolled into view, chat fits a phone screen
- [x] `DatePicker`/`MomentPicker` replace the browser's date inputs; template example cards due at 17.00
- [x] Laporan statuses: "Sesuai jadwal", "Tanpa tenggat"; template list "To Do" → "Antrean"; copy uses "kamu"
- [x] Beranda: "Perlu perhatianmu" heading, calm empty state, "Berikutnya", logo step can be skipped
- [x] After main PR #14 (`address`, `siteLink`) merges: `bun run sync-main`, then `address: 'kamu'` and
      `siteLink: false` in `src/project/config.ts`

## Sample data (2026-12-12)

- [x] "Isi data contoh" for the owner of an empty workspace: the demo company made in one Durable Object write
      (`sample.ts`), sample people who cannot sign in, invitations held while it is there
- [x] "Data contoh" badge, Beranda banner, "Hapus data contoh" (type HAPUS) that empties the workspace
- [x] `bun run seed:demo` uses the same route (demo password only in `bun run dev`)
- [x] Browser pass on an empty local workspace (2026-12-13): offer at every setup step, seed, badge, banner, Laporan,
      held invitation, removal with HAPUS

## Instant UX

A separate track from the product phases above. Work in `src/features/ruangtim/` only; paths below are relative
_to that plugin_. Use the existing TanStack Query client, HTTP writes, visibility-filtered WebSocket and read-only
PWA. No starter edits, new state library, polling or offline write queue. Acceptance: [SPEC](SPEC.md#instant-ux).

**Order:** UX-1 first. UX-2, UX-3 and UX-4 use its cache rules; implement in that order, then UX-5 across the
finished flows. Each checkbox is a reviewable step. Leave it open until committed and checked.

**How to measure:** Use the same demo workspace, browser and device for baseline and repeat runs. At desktop and
390 px, record a cold open separately, then five warm runs at normal latency, 500 ms and 1 s simulated round-trip
latency. Use browser Performance screenshots for input → first relevant paint and Network for GETs by URL through
settlement. Record median, worst case, failed attempts and unrelated GETs per action before/after. Never count a
spinner as the changed value. Target median pressed feedback <50 ms and local changes, pending rows and warm
navigation <100 ms at each latency. Measure animation completion and server acknowledgement separately.

**Phase gate:** Repeat the affected flows with a second authorized browser, a denied write and a dropped connection.
Check convergence after reconnect and the existing one-second realtime goal on a normal connection. Run
`bun run check`, `bun run test` and `bun run init-project --check`; record evidence and remaining failures here.
Use production preview separately from dev for service-worker checks. No phase passes on timing alone.

### UX-1. Cache and targeted refresh

- [x] 1. Capture the baseline: open a card, tick an item, move a card, send a message, switch Tugas → Chat Grup →
      Tugas. Map each HTTP write and socket event to active and inactive URL keys in `app/tasks.ts`, `app/comm.ts`,
      `app/schedule.ts` and `app/live.ts`. Count duplicates from both sources, including conversation listeners.
- [x] 2. Start with the checklist. The starter's `request()` invalidates everything after a write. Use plugin-local
      `fetch` as in `app/me.ts` for targeted writes, preserving JSON, `RequestError`, translated network errors and
      `act` feedback. Reuse the existing key builders; match whole path segments (room 1 is not room 10) and include
      relevant filtered variants. Refresh visible affected data, mark inactive variants stale, leave other keys alone.
- [x] 3. Apply the same rules to board/card writes, chat, comments, cheers, reads, profile changes and related uploads.
      Include dependent summaries, home, personal work, unread counts and affected activity/report views. Keep broader
      refresh for workspace-wide changes and reconnect. Do not rely on a socket being open for local correctness.
- [x] 4. Reconcile `app/live.ts` with local writes: coalesce overlapping refreshes, retain a trailing refresh if a
      newer event arrives during a read. Narrow by known room or conversation; never assume a room event names a card.
      Maintain access checks and content-free events. Reuse `client.ts` and `app/offline.ts` to discard denied or
      previous-session data, cancel obsolete reads and ignore late replies. Persist confirmed reads only.

Exit: The network log shows no unrelated refresh for the two TC-UX-01 actions. Both clients converge without a
reload; a failed or late read cannot reintroduce revoked data. Keep the baseline for UX-2 through UX-5.

Tests: TC-UX-01, TC-UX-02. Exercise key boundaries, socket-before-HTTP and the reverse, disconnect, logout and
account switch. Reuse `realtime.test.ts` and `app-install.test.ts` for existing access and offline coverage.

#### UX-1 results (2026-12-16)

`seed:demo` in isolated local storage, 10 people, 6 rooms,
56 cards. Ego-browser, five warm runs per width and added latency, unlimited bandwidth. Numbers are median/worst
milliseconds before → after, sampled at the animation frame where the expected DOM state appeared, **not** a
paint trace or INP. Return used a separate run targeting the board button (the title also occurred in chat).

| Width | Added ms | Open card | Tick | Move via menu | Open chat | Send | Back to board |
|---|---|---|---|---|---|---|---|
| 1328 | 0 | 142/148 → 423/708 | 166/202 → 303/1583 | 201/240 → 250/781 | 41/50 → 255/392 | 145/159 → 201/531 | 128/140 → 127/151 |
| 1328 | 500 | 1143/1209 → 721/1220 | 1561/1611 → 1128/1143 | 1551/1595 → 1105/1253 | 62/88 → 135/244 | 1068/1080 → 1115/1147 | 96/152 → 100/124 |
| 1328 | 1000 | 2166/2214 → 1129/1146 | 3078/3135 → 2113/2143 | 3081/3119 → 2117/2129 | 72/159 → 97/188 | 2093/2132 → 2124/2361 | 106/129 → 139/321 |
| 390 | 0 | 159/332 → 129/302 | 201/257 → 170/202 | 168/276 → 164/183 | 58/67 → 91/93 | 143/158 → 139/154 | 46/57 → 130/267 |
| 390 | 500 | 1128/1143 → 629/644 | 1563/1610 → 1112/1128 | 1136/1596 → 1124/1129 | 79/86 → 100/109 | 1079/1096 → 1111/1169 | 44/48 → 108/148 |
| 390 | 1000 | 2144/2166 → 1134/1161 | 3092/3189 → 2135/2148 | 3103/3113 → 2122/2140 | 96/110 → 100/115 | 2104/2153 → 2135/2146 | 37/45 → 97/125 |

- TC-UX-01: GETs after a tick or move 13 → 4; send 10 → 4. All 90 final writes settled without duplicate URLs,
  people or profile GETs; no conversation reload on tick/move or board reload on send. Navigation still refetches
  stale queries. Warm timing targets are **not met**: desktop regressed without throttling, and chat still waits for
  the write and read. Fresh page load to board (not a cleared browser cache), one run per width: 651 → 2349 ms
  desktop, 725 → 897 ms phone. Recheck under controlled load before attributing timing changes to the code.
- Two tabs saw a second account's change in 653 ms. Verified HTTP-only save while disconnected, a missed change
  recovered on reconnect, a revoked room disappearing and a rejected write (404). CDP offline alone did not close
  an existing socket; the reconnect test explicitly disconnected the local app socket while offline.
- TC-UX-02: production preview reopened board and chat offline, preserved an unsent draft without replay, kept the
  previous confirmed board during a pending move, cleared IndexedDB on logout and stored only the new user's rows.
  Checked a cheer, bell read-all and 360 px layout. Typecheck, starter guard, production build and all 181 Ruang Tim
  tests passed (20 files, including `refresh.test.ts`).

### UX-2. Immediate task edits

- [x] 1. In `app/card/CardParts.tsx` and `app/tasks.ts`, make one checklist tick update the row, checklist totals,
      card progress and visible Tugas Saya together. Keep pending edits separate from confirmed data. Serialize writes
      to the same field while displaying the latest intent. On rejection remove only that edit, reconcile and explain.
- [x] 2. Replace `patchBoard` with pending overlays in `app/board/BoardViews.tsx` to cover failed drops, calendar changes and the status
      menu. Keep list, position, completion type and sheet in sync. Reconcile with server ordering, including filters.
- [x] 3. Apply to dates, labels, non-sensitive assignee edits, archive and restore in `app/card/CardSheet.tsx` and
      `CardActions.tsx`. Reuse `app/feedback.tsx` for undo: show the reversal immediately, send the inverse after
      success only, and never undo a later edit. Leave secret membership and cross-room moves server-confirmed.

Exit: No snap-back on success; a rejected edit leaves the last confirmed value plus any newer intent. Another
person's change survives rollback. No optimistic result is stored as an offline snapshot.

Tests: TC-UX-03. Cover two fast toggles, a stale GET, a concurrent edit, failure of the first write, undo before
and after acknowledgement, and a denied move. Reuse `tasks.test.ts` for server rules; check the UI in all four views.

### UX-3. Navigation and card opening

- [x] 1. Reuse warm query results during background refresh. In `app/RoomTasks.tsx` replace the empty lazy fallback
      with a lightweight, closable sheet showing the selected board summary. Start detail, comments and the lazy
      module together on open. In `app/card/CardSheet.tsx` render sections independently; never infer permissions
      from a summary. Keep direct URLs, Escape, ↑/↓ and phone layout working without loading TipTap in the shell.
- [x] 2. Adapt the hover/focus pattern from `usecase/akuntansi` (`ledger/app/peek.tsx`) for cards and frequent
      in-app links. Share query keys and freshness with the destination. On touch, prepare on intentional press,
      not scrolling. Skip fresh/in-flight, offline and data-saver requests. No bulk prefetch, read marks or writes.
- [x] 3. Compare hits and unused requests. Only prepare one adjacent card after repeated keyboard navigation if
      it improves measured opens. Check that speculative reads do not evict actually visited boards or chats offline.

Exit: An uncached direct link has a usable loading panel; a warm return shows content on first paint. Rapid A → B
never shows A in B's sheet. Hovering across the board does not fetch every detail or change unread counts.

Tests: TC-UX-04. Check keyboard, pointer and touch, cold/warm, close before load, denied details and slow comments.

### UX-4. Chat, comments and retries

- [x] 1. Make retries safe first. Adapt `usecase/feedback`'s `clientId` pattern and tests. Append a plugin migration
      for nullable send IDs on `rt_messages` and `rt_comments`, unique per author and send ID in each table. Validate
      IDs at the route boundary. In `chat.ts` and `comments.ts`, inside the existing write transaction, check access
      and target before returning a prior ID; reject reuse across targets. Do not repeat mentions, activity or alerts.
      Return the correlation ID to the sender on reads so a socket-triggered GET can arrive before the POST response.
- [x] 2. In `app/chat/ChatView.tsx`, snapshot text, mentions and reply target, clear only the submitted draft and
      show a pending row. Accept consecutive sends without waiting. Reconcile by send ID then server ID, never text.
      Keep pending rows out of read receipts, paging cursors and IndexedDB. Preserve scroll when loading history.
- [x] 3. Apply the same send lifecycle to the shared composer in `app/card/CardParts.tsx`, replies and inline Balas.
      Preserve rich text, parent and occurrence. Keep failed entries scoped to this user and thread in memory; retry
      with the same ID, not on reconnect. Preserve drafts on offline refusal. Show actual upload progress or pending
      state for files/voice; do not report success before upload or automatically replay uploads.

Exit: Consecutive messages and comments appear immediately. A lost acknowledgement followed by retry creates one
entry, not two; a failed send cannot erase the next draft or appear in a different chat.

Tests: TC-UX-05, TC-UX-06. Extend `comm.test.ts` for duplicate POSTs, two distinct IDs with identical text,
changed target, revoked access and single notification. Check group/direct chats, replies, repeated-event comments,
backup lock, reversed response order, navigation mid-send and an offline attempt in the browser.

### UX-5. Feedback and continuity

- [x] 1. Apply the UX-2 pattern to cheers and notification reads in `app/Notifications.tsx`, `app/comm.ts` and
      `app/live.ts`. Reconcile list, unread-only view and bell against server counts; do not subtract twice or
      blindly retry a toggle. Replace fire-and-forget writes where rollback needs a result.
- [x] 2. In `app/RoomTasks.tsx`, `app/RoomWorkspace.tsx` and `app/nav.tsx`, restore per-room filters, board and
      column scroll, and focus on return. Respect explicit URL view/card and browser history. Clear state on logout.
- [x] 3. Use existing page, feedback and sheet components. Keep prior content on refresh, skeletons only for missing
      sections, local pending/error feedback instead of page locks or routine success toasts. Announce failures and
      retries accessibly. Target 100–150 ms for menus and 150–200 ms for sheets and moves, without delaying input;
      respect `prefers-reduced-motion` and preserve non-drag actions.
- [x] 4. Repeat the UX-1 baseline and record before/after results and request counts. Check keyboard, touch,
      slow network, offline read-only preview and two-client agreement across the whole track.

Exit: Returning to the board preserves context. Counts agree after rapid interactions and failure. Feedback and
warm navigation meet the timing targets with and without motion; no draft loss, duplicate sends or access leaks.

Tests: TC-UX-07, TC-UX-08. Check one/all read, a simultaneous incoming notification, failed cheer, browser Back,
focus after closing a sheet and reduced motion. Repeat the earlier acceptance checks as regression coverage.

#### UX-2–5 results (2026-12-17)

Ego-browser, local production preview, same demo workspace, five warm runs per cell. Compare with the UX-1
results above (dev, not the same build mode). Median/worst ms from input to the animation frame with the new
DOM value; not INP. Open requires the actual checklist, not the loading panel. Send requires the message text.
Frame is the first frame after input across all actions, not a measurement of physical display latency. ACK is
the first write response across tick/move/send. Acknowledgement does not block the next action.

| Width | Added ms | Open | Tick | Move | Chat | Send | Return | Frame | ACK |
|---|---|---|---|---|---|---|---|---|---|
| 1328 | 0 | 51/79 | 28/36 | 41/48 | 37/129 | 14/25 | 36/124 | 25/79 | 20/91 |
| 1328 | 500 | 58/121 | 29/37 | 35/47 | 43/55 | 16/21 | 44/60 | 25/121 | 504/514 |
| 1328 | 1000 | 81/93 | 43/50 | 45/49 | 50/54 | 17/24 | 53/110 | 32/93 | 1008/1019 |
| 390 | 0 | 95/112 | 39/61 | 45/184 | 60/74 | 27/327 | 44/74 | 37/327 | 96/467 |
| 390 | 500 | 61/159 | 34/41 | 32/39 | 35/87 | 15/18 | 34/38 | 24/159 | 507/525 |
| 390 | 1000 | 85/116 | 50/73 | 58/114 | 57/144 | 21/77 | 32/81 | 32/116 | 1013/1037 |

- Fresh document to board: 335/801 ms desktop/phone. First summary: 35/17 ms; first checklist: 165/95 ms.
  Browser cache was not cleared. All 30 warm cycles completed; not every run was under 100 ms. Two phone batches
  had incomplete network timing captures (0 ms: move, 500 ms: send). Repeated both whole batches with a longer
  settle window; initial open medians were 128 and 59 ms. Worst initial chat time was 713 ms.
- TC-UX-01/02: all 90 measured writes had four distinct follow-up GETs. No people/conversations after a tick,
  no board after send. A second account reached both tabs in 344 ms. A missed change arrived on reconnect;
  revocation closed the sheet and the next write returned 404. Navigation still checks auth and stale queries. Offline preview
  kept the confirmed count during a pending tick, reopened the board/chat, and did not replay an offline draft.
  Logout left zero stored rows; all rows after the switch belonged to the new account.
- TC-UX-03: two fast ticks, calendar drag both ways, board drag, status, early/late undo, archive undo, labels,
  assignments and a blocked move with rollback. Worker tests cover stale undo and rebasing over a newer edit.
- TC-UX-04: hover then focus prepared four reads; opening the second card used two. No seen POST on intent.
  No evidence for extra adjacent reads, so leave them off. Verified close during load, rapid A → B, denied
  detail and a delayed comments response with the task already interactive.
- TC-UX-05/06: group and private sends, next draft, identical text, file pending state, rich comments, replies,
  inline Balas and separate recurring meetings. A local proxy replaced a committed 201 with a 503 and delayed
  GETs: manual retry returned the same ID and one row. Worker tests cover permissions and single side effects;
  send-store tests cover reversed replies and no automatic voice/file retry. History retained a 65 px offset.
- TC-UX-07/08: blocked cheer rolled back, marking all read left a concurrent arrival unread. Verified browser Back,
  filters, all four views, board scroll (580 px restored), keyboard, touch, 360/1328 px screenshots, 120 ms menu,
  150 ms sheet and 0 ms reduced-motion sheet. The chat composer kept a draft typed during session revalidation.

### Instant create follow-up

- [x] Audit Ruang Tim POSTs and other create triggers, distinguishing rapid entry from publication and access changes.
- [x] Reuse send IDs, pending state and scoped refreshes for cards, lists, checklists and their items. Test concurrent input, failures, permissions and retry.
- [x] Cover the other composers, dialogs and upload paths with immediate feedback and safe recovery. Verify on desktop and mobile with 1,000 ms added latency.

Exit: Creating work no longer blocks entering the next task or erases a newer draft. Pending work stays separate from confirmed data. Tests: TC-UX-09–11.

Verification (2026-12-17, isolated production preview with sample data, 1,000 ms added latency):
- `bun run check`, `bun run init-project --check`, and `bun run test` pass: 84 test files passed, 6 skipped;
  817 tests passed, 65 skipped. New Worker tests cover create-ID replay, sender-only correlation, permissions,
  deleted results, copies and duplicate side effects. `creates.test.ts` covers queue ordering, retry, socket
  echoes, offline/session reset and forbidden creates.
- TC-UX-09/10 (browser, 1328 px and 390 px): rapid board and checklist entries cleared only their draft, kept focus,
  showed pending rows at 8–46 ms, kept the next draft, and persisted identical names as distinct records. Failures
  kept the name with Coba lagi, retried with the same client ID and saved once. Offline entry kept the draft and
  queued nothing. A blocked request and a blocked dialog create both recovered after retry without duplicates.
- TC-UX-11 (browser): new list, Ceklis, folder, global Buat tugas, document, announcement, event, room, question,
  label, upload, new conversation and chat all showed immediate pending feedback and settled to one confirmed
  record. New list/Ceklis/folder were 11–36 ms; dialogs were 22–63 ms. Upload failure offered an explicit retry
  rather than silently resending multipart data. Invitation creation in the sample workspace is intentionally
  blocked by the sample-data notice; Worker tests cover invitation creates.
- UI details: pending rows are dashed and marked Menyimpan…; dialogs keep drafts open on failure and reject
  repeated submit; sensitive dialogs guard duplicate confirmation. No starter file edits or new dependencies.

## Progress log

- 2026-12-16 — Planned Instant UX 1–5; implemented and measured UX-1 locally. Offline writes deferred.
- 2026-12-17 — UX-1 committed as `0a373e457b`. Implemented and verified UX-2–5 in `5451c0e7c1`.
 - 2026-12-17 — Installer release `ruangtim/v0.5.0` includes Instant UX and the starter locale merge (`184686439e`).
 - 2026-12-17 — Audited and fixed all Ruang Tim create interactions (create IDs, pending rows, drafts, retry and
   dialog guards). `bun run check`, `bun run init-project --check`, full tests (817 passed) and browser QA on desktop
   and mobile pass; PLAN progress: create follow-up complete.
- 2026-12-17 — Merged starter update (PR #27), reran full checks (818 passed), built installer package and released
  `ruangtim/v0.6.0`.
- 2026-12-17 — Patch release `ruangtim/v0.6.1`: inline pending dots and instant labels in the card's label picker.
- 2026-12-17 — Patch release `ruangtim/v0.6.2`: the room's labels can be renamed, recolored and deleted from Pengaturan ruang.
- 2026-12-17 — Patch release `ruangtim/v0.6.3`: recently opened rooms stay in place in the sidebar when clicked.
- 2026-12-30 — The acting admin's own password is asked before Ruang Tim opens an admin account (starter PR #42).

## Open questions

- Should Administrators be able to read direct messages for compliance? Answered 2026-11-19: no, they stay private.
- Email provider for phase 5: answered 2026-12-12: the company's own SMTP server, through a `mail` plugin on `main`
  (settings in the database, password as an encrypted secret, outbox with retries).
