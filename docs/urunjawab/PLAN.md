# UrunJawab: build plan

Status: released as 0.1.1 (`urunjawab/v0.1.1`); next, install it and try Google login (2026-12-25). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Commit to `usecase/urunjawab`; never merge it into the starter's `main`. Take starter changes with `bun run sync-main`.
- One plugin, `src/features/urunjawab/`; `Db` methods start with `urunjawab`, migrations with `urunjawab_`, tables with `uj_`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Each step ends with `bun run check`, `bun run test`, and, when it has a screen, a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- Code taken from another branch (SPEC "Reuse") is copied with its tests, never imported.
- No step needs a starter change so far. The user allows one where the app really needs it (2026-12-24): mark the step "needs main first", make it in the starter with the old behaviour as its default, then sync.
- Rewrite `HANDOFF.md` at the end of every session.

## Decisions for the build

- **The server comes first, for every phase together** (changed 2026-12-24, was: phase by phase). The rules of phases 1 and 4–8 touch the same few functions (`setStatus`, the rights of `viewer.ts`), so their data, rules, API routes, and tests were written in one go, all migrations included. The phases below still order the screens.
- **One function changes a post's status** (`setStatus` in `posts.ts`). Publishing, rejecting, deleting, and restoring all go through it, in one transaction: `listed`, `answer_count`, tag counts, `hot`, the author's points, and the search row. Nothing else writes `uj_posts.status`.
- **Points are changed by the difference**, together with the vote, acceptance, or status that causes it. A test recounts them from the votes and compares.
- **Public pages are rendered by the server**, with one React client entry for what needs the browser: votes, comments, the editor, dialogs. The session user comes from the starter's `authStatus`.
- **The server's files follow the subject**: `viewer.ts` (rights), `posts.ts`, `reactions.ts` (votes, accepting, comments), `moderation.ts` (review, reports, tags, moderators), `queries.ts` (what pages read, search), `profiles.ts`, `notifications.ts`, `rate.ts`, `cache.ts`, each running inside the Durable Object. `plugin.ts` only delegates.

## Phases

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-24).
- [x] Prototypes for the main screens reviewed by the user (2026-12-24).
- [x] `src/project/config.ts`: `disabled: ['home', 'notes', 'mcp']`, `areas: 'combined'`, `address: 'kamu'`.

Exit: SPEC approved, prototypes reviewed, the starter's own tests pass with those plugins off.

### 1. Questions, answers, and review: data and rules

- [x] Migration `urunjawab_0001_core`: `uj_profiles`, `uj_posts`, `uj_questions`, `uj_tags`, `uj_question_tags`. `contract.ts`: types, limits, slugs, and the input checks with SPEC section 5's messages.
- [x] Profiles: handle from the display name, made at the first write; who is a moderator and who is approved.
- [x] Ask and answer, `pending` or `published`; at most 3 waiting; `setStatus`; tags chosen from the existing ones or created.
- [x] Approve and reject; an edit of one's own waiting or rejected post.
- [x] API routes for all of these, thin.

Exit: through the API a new account asks, a moderator approves, and the question and its answers can be read. Tests: TC-03, TC-04, TC-06.

### 2. The public site

- [x] Document, header, footer, and theme (copy the approach of `usecase/feedback`, `portal/Document.tsx`), with the site name and logo from the starter's settings.
- [x] Markdown renderer from `usecase/feedback` (`markdown.ts`), adding `rel="ugc nofollow noopener"`; dependency `markdown-it`.
- [x] `/` with its three sorts, `/tag`, `/tag/<slug>`, `/t/<id>/<slug>` with answers; paging; empty and not-found pages.
- [x] Client entry: `/tanya`, the answer form, the editor with preview; a visitor goes to login and comes back.
- [x] Demo data for local work, `scripts/seed-urunjawab-demo.ts` (approach of `usecase/feedback`).

Exit: a visitor browses and an admin asks and answers in the browser. Tests: TC-17.

### 3. Review queue and first staff pages

- [x] `/app/moderasi`, tab `Antrean`: approve, and reject with a reason.
- [x] `/app/tulisan`: own posts by status, the reason of a rejection, "Sunting dan kirim lagi". `/app` leads here until phase 7.
- [x] `/admin/moderator` and `/admin` (numbers, and what setup still lacks: Google login).
- [x] `client.ts`: sidebar entries by right, and the number waiting in the top bar (`header` slot).

Exit: the whole path of a new account works in the browser, from the first question to a published one. No SPEC check is finished here; the rules under it are phase 1's.

### 4. Comments, votes, and accepted answers

- [x] Migration `urunjawab_0002_votes_comments`: `uj_votes`, `uj_comments`.
- [x] Votes: up, down, change, withdraw; `vote_count`, `hot`, and points in the same transaction. The level needed for a downvote comes in phase 5.
- [x] Accepted answer: accept, change, withdraw, with points.
- [x] Comments: write and delete.
- [x] The vote control, comments, and "Terima jawaban ini" on the question page.

Exit: members vote, comment, and mark the answer that solved it. Tests: TC-05, TC-08, TC-09.

### 5. Levels, editing, deleting, and closing

- [x] Settings: `Reputasi` and the three thresholds; one function that says which rights an account has, with reputation on and off, used by every rule.
- [x] Downvotes and new tags by level.
- [x] Migration `urunjawab_0003_revisions`: editing one's own and other people's posts, the 5-minute rule, the 409, `/t/<id>/riwayat`.
- [x] Deleting and restoring, with the tab `Dihapus`.
- [x] Closing and reopening, with the duplicate's link.
- [x] Points and level beside names on the public site.

Exit: rights follow points, and an admin can turn that off. Tests: TC-07, TC-10, TC-11, TC-12, TC-13, TC-14, TC-20.

### 6. Search, similar questions, and SEO

- [x] Migration `urunjawab_0004_search`: `uj_search` (FTS5, trigram), filled from the published posts; `setStatus` and edits keep it current. Query helpers from `usecase/feedback` (`search.ts`).
- [x] `/cari`, and "Tanyakan ini" when nothing is found.
- [x] Similar questions on `/tanya`.
- [x] Canonical URLs, descriptions, `QAPage` data, `noindex`; `/sitemap.xml` and `/robots.txt` from `usecase/blog`.

Exit: a solved question can be found on the site and by a search engine. Tests: TC-02, TC-15, TC-16, TC-26.

### 7. Profiles and notifications

- [x] `/u/<handle>`, and `/app/profil` with bio and levels.
- [x] Migration `urunjawab_0005_notifications`; the seven kinds, mentions in comments, at most 100 kept. Approach of `usecase/ruangtim` (`notifications.ts`), without sockets.
- [x] `/app` becomes `Notifikasi`; the bell with the unread number on the public site and in the top bar.
- [x] Deleted accounts: "Pengguna dihapus" everywhere, with counts and points of others unchanged.

Exit: members hear about answers and have a public page that never shows their email. Tests: TC-01, TC-18, TC-23, TC-24.

### 8. Reports, tags, and limits

- [x] Migration `urunjawab_0006_reports`: reporting posts and comments; the tab `Laporan`.
- [x] `/app/moderasi/tag`: rename, describe, merge, delete.
- [x] "Cabut persetujuan" on the public profile.
- [x] Migration `urunjawab_0007_rate`: daily limits (`usecase/feedback`, `rate.ts`); `uj_rate` in `rowlessTables`.
- [x] Turnstile for accounts not yet approved: settings and check from `usecase/shopkit`; `/admin` says when it is not set.

Exit: moderators keep the community clean without an admin's help. Tests: TC-19, TC-21, TC-22, TC-25.

### 9. Quota and final check

- [x] Memory cache in the Durable Object and the Worker's 30-second cache for visitors (`usecase/feedback`, `cache.ts`); signed-in requests skip the Worker's.
- [x] Measure the rows read by `/`, a question, a tag, and search with 50,000 seeded questions; compare with SPEC section 11 and fix what is over.
- [x] The whole path in the browser with every role, at desktop width and at 360 px.
- [x] Install steps for an admin in `README.md`: Google login, public signup, Turnstile, first moderator.

Exit: ready for a first deploy. Tests: TC-27, TC-28.

### Last. Release

- [x] `title` and `description` in `src/project/installer.json`, for the installer catalog; the package builds with `scripts/release.ts`.
- [ ] Deploy and tag a release only when the user asks (`websiap-release` skill).

## Later

- Private communities for teams.
- Image upload.
- Following tags and questions; email notifications.
- Badges, AI answers from the archive, MCP tools for questions.

## Progress log

- 2026-12-24: project created; SPEC approved (user); prototypes of every screen approved (user); this plan written.
- 2026-12-24: data, rules, API routes, and tests of phases 1 and 4–8 (TC-03 to TC-16, TC-18 to TC-23, TC-25).
- 2026-12-24: the public site: lists, questions, tags, search, profiles, history, asking and editing, SEO (TC-01, TC-02, TC-17, TC-24, TC-26, TC-27); demo data.
- 2026-12-24: the app's pages: notifications, own posts, profile, moderation, tags, admin summary, moderators; every action tried in the browser at 1280 and 360 px. MCP connections turned off: no tool here needs them.
- 2026-12-24: phase 9: rows read measured with 50,000 questions. Search and similar questions read 100,000 rows for common words, the admin totals and the sitemap the whole table; all are bounded now (`rows.test.ts`). Every page visited as every role at 1280 and 360 px (TC-28); install steps in `README.md`.
- 2026-12-24: pushed; sidebar grouped as in the prototypes (`Moderasi`, `Pengelolaan`, `Sistem`); Turnstile tried with Cloudflare's test keys; a 0.1.0 package built locally, not tagged.
- 2026-12-24: 0.1.0 tagged at `b14b8d0b97` and uploaded to the installer catalog (user asked).
- 2026-12-25: editing from the question page opens a sheet; the edit page stays for new tabs and "Sunting dan kirim lagi". Tried in the browser at 1280 and 360 px.
- 2026-12-25: the public header links admins to the admin panel and moderators to moderation.
- 2026-12-25: 0.1.1 tagged at `070e8cc761` for the installer catalog (user asked).
- 2026-12-30: fixes for 0.1.2: moderators erase an old version (TC-29, migration `urunjawab_0008_removed_versions`), restoring brings back the status from before (TC-30, `urunjawab_0009_deleted_from`), asking without a tag while there is none (TC-31), the overview's signup text, and role names. Upgrade test from 0.1.1 (`upgrade.test.ts`). Not tagged.
- 2026-12-30: `Hapus permanen` for deleted posts and comments (user asked; TC-32, `urunjawab_0010_erased`); merged the starter's PR #42.
- 2026-12-30: 0.1.2 tagged at `c579c950f8` for the installer catalog (user asked).
