# Ruang Tim: plan

Build log and checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests
pass (`bun run check`, `bun run test`). Each phase ends with a note in `HANDOFF.md` (what was built, what was
decided, what is next).

Status: phase 0 done 2026-11-18; phase 1 done 2026-11-19; phase 2 done 2026-11-19; phase 3 done 2026-11-19 (see HANDOFF.md).
Phase 4 done, manual pass included (2026-11-19). Phase 5: PWA done; invitation email built 2026-12-12 on the starter's
`mail` plugin (own SMTP server).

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

## Open questions

- Should Administrators be able to read direct messages for compliance? Answered 2026-11-19: no, they stay private.
- Email provider for phase 5: answered 2026-12-12: the company's own SMTP server, through a `mail` plugin on `main`
  (settings in the database, password as an encrypted secret, outbox with retries).
