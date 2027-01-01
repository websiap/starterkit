# UrunJawab: requirements and design

Status: approved by the user on 2026-12-24 (this document, not the build).

UrunJawab is a public question-and-answer community for one topic or one community per deploy. Anyone reads; members who sign in with Google ask, answer, comment, and vote; the asker marks the answer that solved it. The goal is a searchable archive of solved questions that search engines can find. The product idea follows Apache Answer (github.com/apache/answer, read on 2026-12-24 at `main`).

Companions: [`spec-interactive.html`](spec-interactive.html) (overview and rule simulator) and [`prototypes/`](prototypes/index.html) (screens). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope:

- Questions with tags, answers, comments, up and down votes, one accepted answer.
- Search, and similar questions while a title is typed.
- Review of new accounts, reports, closing, moderators, edit history.
- Reputation points with levels that unlock rights. An admin can turn it off.
- Public profiles, notifications inside the app, SEO (`QAPage`, sitemap).

The UI is in Indonesian (`id-ID`) and addresses the reader as "kamu" (`address: 'kamu'`).

Out of scope unless the user asks:

- Image or file upload, private (team-only) communities, following tags or questions, email notifications, badges, AI answers, MCP tools for questions, view counts, bookmarks.
- Several communities in one deploy.
- Import from Apache Answer or another forum.
- Password accounts for members, and self-service account deletion (an admin deletes an account).

### Where we deliberately differ from the reference

- Written anew for our stack; no code, text, or images of Apache Answer, and never its name or logo in the product.
- **No view counter.** The reference writes to the database on every view, which would use up the Free Plan's 100,000 rows written per day.
- **"Ramai" needs no scheduled job.** The reference recomputes a hot score on a schedule; ours changes only when a vote or an answer arrives (section 4).
- Reputation has a few fixed point values and three thresholds instead of about 130 configuration keys.
- No plugin system, themes, or custom CSS/HTML.

### Reuse

| Piece | Take from |
|---|---|
| Accounts, Google login and its return path (`next`), users page, SMTP, backup, logo, settings | `main` |
| Public SSR pages with a client entry, in-memory cache cleared on writes | `usecase/feedback` (`portal/`, `cache.ts`) |
| FTS5 trigram query helpers, Markdown renderer without HTML or images, rate counter | `usecase/feedback` (`search.ts`, `markdown.ts`, `rate.ts`) |
| Mentions and in-app notifications | `usecase/ruangtim` (`rt_mentions`, `rt_notifications`) |
| Turnstile | `usecase/shopkit` (`turnstile.ts`, `site/turnstile.ts`) |
| Sitemap, robots | `usecase/blog` (`routes/public/sitemap.xml.tsx`, `robots.txt.tsx`) |

No starter change is needed. One plugin, `src/features/urunjawab/`; `Db` methods start with `urunjawab`, tables with `uj_`. The starter's `home`, `notes`, and `mcp` are disabled, and `areas` is `combined`.

## 2. Roles and access

Starter roles stay `admin` and `member`. Moderator is a flag this plugin keeps. All access is decided in the Durable Object; a record the user may not see answers 404.

| Role | Sees | Changes |
|---|---|---|
| Visitor (no session) | Published questions, answers, comments, tags, profiles | Nothing |
| New member (not yet approved) | The above, and their own waiting or rejected posts | Asks and answers (each waits for review, at most 3 waiting), edits their own waiting or rejected posts, reports |
| Member (approved) | Same, plus edit history | Asks, answers, comments, votes; edits and deletes their own; accepts an answer to their question; more by level (section 8) |
| Moderator | Everything published, waiting, rejected, or deleted; reports | Reviews, edits, closes, deletes, restores, and erases any post (comments: deletes and erases), manages tags, withdraws an account's approval |
| Admin | Everything | All a moderator does; settings, accounts, moderators |

- **Approval**: an account becomes approved when a moderator approves its first post. Admins and moderators count as approved.
- **Withdrawn approval**: published posts stay, but the account cannot edit them, comment, or vote, and new posts wait for review.
- A deactivated account cannot sign in (starter); its posts stay.

## 3. Data model

Ids are integers. Times are ISO strings in UTC. Text is stored as Markdown and rendered when shown.

### `uj_profiles` (one per account, made at its first write)

`user_id` PK (cascade), `handle` UNIQUE, `bio` (0–300), `points` (default 0), `approved_at` NULL, `is_moderator`, `created_at`.

- `handle` is made from the display name (`budi-santoso`, then `budi-santoso-2`; `anggota-<id>` when fewer than 3 usable characters) and never changes. **The starter username is never shown in public**: for a Google account it is derived from the email address. Neither is the email.

### `uj_posts` (questions and answers)

`id`, `kind` (`question`|`answer`), `question_id` NULL (answers only), `author_id` NULL (set null), `body`, `status` (`pending`|`published`|`rejected`|`deleted`), `reject_reason`, `deleted_from` NULL (the status before a deletion), `vote_count`, `created_at`, `updated_at`, `edited_by` NULL, `erased_by` NULL (set null), `erased_at` NULL.

One table for both, so votes, comments, revisions, reports, review, and search each point to one place.

### `uj_questions`

`post_id` PK, `title`, `slug`, `listed` (1 only while the post is published), `answer_count` (published answers), `accepted_answer_id` NULL, `closed_reason` NULL (`duplicate`|`off_topic`|`unclear`), `duplicate_of` NULL, `hot`, `created_at` (when it was first published). One partial index per sort order, on listed questions only.

### `uj_tags`, `uj_question_tags`

Tag: `id`, `slug` UNIQUE, `name` (2–35), `description` (0–500), `question_count` (listed questions). Link: `question_id`, `tag_id` (PK both).

### `uj_votes`

`id`, `post_id`, `voter_id` NULL (set null, so counts stay right when an account is deleted), `value` (1|-1), `created_at`. UNIQUE (`post_id`, `voter_id`).

### `uj_comments`

`id`, `post_id`, `author_id` NULL (set null), `body`, `created_at`, `deleted_at` NULL, `erased_by` NULL (set null), `erased_at` NULL.

An erased post or comment (section 9) keeps its row with a fixed text in place of its own.

### `uj_revisions`

`id`, `post_id`, `editor_id` NULL (set null), `title` NULL, `body`, `tags` NULL (JSON), `created_at`: the version that an edit replaced. `removed_by` NULL (set null), `removed_at` NULL: a removed version keeps its row, with an empty body and no title or tags (section 9).

### `uj_reports`

`id`, `post_id` or `comment_id`, `reporter_id` NULL (set null), `reason` (`spam`|`abusive`|`not_answer`|`duplicate`|`other`), `note` (0–300), `status` (`open`|`handled`|`dismissed`), `handled_by` NULL, `created_at`, `handled_at` NULL.

### `uj_notifications`

`id`, `user_id` (cascade), `kind` (`answer`|`comment`|`mention`|`accepted`|`edited`|`approved`|`rejected`), `post_id`, `comment_id` NULL, `actor_id` NULL, `created_at`, `read_at` NULL. Only the newest 100 per account are kept.

### `uj_search`, `uj_rate`

`uj_search`: FTS5 (`title`, `body`, trigram), rowid = post id; holds published posts only, written in the same transaction as the post. Its `secure-delete` option is on, so the words of a replaced text do not stay in the index. `uj_rate`: rate counters, left out of backups (`rowlessTables`).

## 4. Browsing

| Path | Shows |
|---|---|
| `/` | Questions, 20 per page. Sorts: `Terbaru` (default), `Ramai`, `Belum terjawab` (open questions without a published answer). |
| `/t/<id>/<slug>` | A question with its comments, then answers, 20 per page: accepted first, then most votes, then oldest. An outdated slug redirects (301). |
| `/tag`, `/tag/<slug>` | All tags by number of questions; one tag's questions with the same sorts. |
| `/cari?q=` | Search results. |
| `/u/<handle>` | Display name, photo, bio, join date, points and level (when on), published questions and answers. |

- `hot = age_days(created_at since 2026-01-01) + 2 × log2(1 + max(vote_count, 0) + 2 × answer_count)`. It is stored and changes only with a vote or an answer; newer questions pass older ones without any job.
- A deleted account's posts and comments show "Pengguna dihapus".
- An empty community shows "Belum ada pertanyaan. Jadilah yang pertama bertanya."

## 5. Asking, answering, commenting

- `/tanya` (needs a session; a visitor goes to login and comes back): title, body, tags. While the title is typed (from 10 characters, after a pause of 500 ms), up to 5 similar questions appear above the form.
- An answer is written under the question. One published or waiting answer per person per question: "Kamu sudah menjawab pertanyaan ini. Sunting jawabanmu yang ada."
- Editor: a text area with a Markdown toolbar and a preview. Fenced code is shown as code. No HTML and no images; links open in a new tab with `rel="ugc nofollow noopener"`.
- `@handle` in a comment notifies that person, at most 5 per comment.

| Rule | Message |
|---|---|
| Title 15–150 characters | "Judul harus 15–150 karakter." |
| Question body 20–20,000 characters | "Isi pertanyaan harus 20–20.000 karakter." |
| Answer body 20–20,000 characters | "Jawaban harus 20–20.000 karakter." |
| Comment 2–600 characters | "Komentar harus 2–600 karakter." |
| 1–5 tags; none is fine while the community has no tags at all, since most members may not make one | "Pilih 1 sampai 5 tag." |
| A new tag needs the right to create one (section 8) | "Tag \"{tag}\" belum ada. Pilih tag yang tersedia." |
| Closed question takes no new answers | "Pertanyaan ini sudah ditutup." |
| Comment or vote before approval | "Kamu bisa berkomentar dan memberi suara setelah tulisan pertamamu disetujui." |

**Editing and deleting**

- Authors edit their own posts. On the question page "Sunting" opens a sheet over it; `/tanya?sunting=<id>` is the same form as a page (a new tab, and "Sunting dan kirim lagi"). Each edit of a published post stores the replaced version as a revision, except the author's own edits within 5 minutes of the last change. Members see the history at `/t/<id>/riwayat`. There its author reads how to ask a moderator to remove a version with personal data (section 9).
- An edit based on an old version is refused (409): "Tulisan ini sudah diubah orang lain. Muat ulang lalu coba lagi."
- An author deletes a question only while it has no published answers: "Pertanyaan yang sudah dijawab tidak bisa dihapus." An accepted answer cannot be deleted by its author: "Jawaban yang diterima tidak bisa dihapus."
- Deleting only hides the post (`deleted`); a moderator can restore it, to what it was before: a waiting post returns to the queue and a rejected one stays rejected. A post deleted by 0.1.1 or older, where that is not known, returns to the queue. When a moderator deletes the accepted answer, the question has no accepted answer any more, also after the answer is restored: the asker accepts again. Comments are deleted by their author or a moderator and cannot be edited.

## 6. Votes and accepted answers

- One vote per person per question or answer: up, down, changed, or withdrawn. Comments have no votes.
- Own posts: "Kamu tidak bisa memberi suara pada tulisanmu sendiri."
- A downvote needs the right to do so (section 8): "Kamu perlu {n} poin untuk memberi suara turun."
- Only the asker accepts, one published answer at a time, and may change or withdraw it. They may accept their own answer, which gives no points.

## 7. Search and SEO

- Search covers the titles and bodies of published questions and answers, one result per question, 20 per page. Words shorter than 3 characters match titles only; a search with nothing else looks at the newest 2,000 questions.
- No match: "Tidak ada hasil untuk \"{q}\"." with a button "Tanyakan ini".
- A question page has a canonical URL, a description from its body, and `QAPage` structured data once it has an answer. Search pages, edit history, and profiles without posts are `noindex`.
- `/sitemap.xml` lists published questions and tags; `/robots.txt` points to it.

## 8. Reputation and levels

Settings: `Reputasi` on or off (default on), and the points for levels 2, 3, and 4 in one field, `Ambang tingkat` (default "50, 250, 1000"; each must be higher than the one before: "Ambang tingkat harus berurutan naik.").

| Event | Points for the author |
|---|---|
| Question voted up | +5 |
| Answer voted up | +10 |
| Question or answer voted down | −2 |
| Answer accepted (not by its own author) | +15 |

Withdrawing a vote or acceptance takes its points back, and so does deleting the post; restoring returns them. The screen never shows less than 0.

| Level | Name | Right added |
|---|---|---|
| 1 | Warga | Ask, answer, comment, vote up, report |
| 2 | Aktif | Vote down; create a tag while asking |
| 3 | Tepercaya | Edit other people's questions and answers (the author is notified) |
| 4 | Penjaga | Close and reopen questions |

- **Off**: points and levels are shown nowhere. Every approved member may vote down and create tags; only moderators edit other people's posts and close questions.
- Points keep being counted while it is off, so turning it on again gives correct totals.
- Moderators and admins have every right at any level.

## 9. Moderation

`/app/moderasi` has three tabs: `Antrean`, `Laporan`, and `Dihapus` (deleted posts and comments, 50 per page, the last deleted first; posts have `Pulihkan`, all have `Hapus permanen`).

- **Review queue**: waiting posts, oldest first. `Setujui` publishes the post and approves the account; the account's other waiting posts stay in the queue. `Tolak` needs a reason (5–300 characters: "Tulis alasan penolakan."), which the author sees; editing a rejected post sends it back to the queue.
- A new account may have 3 posts waiting: "Tunggu tulisanmu yang lain ditinjau dulu."
- **Withdrawing approval**: a button on the account's public profile, shown to moderators only.
- After sending, the author reads "Tulisanmu menunggu ditinjau moderator." and finds it in `/app/tulisan`.
- **Reports**: any signed-in member reports a post or comment, once while it is open: "Kamu sudah melaporkan ini." A moderator deletes the content, or dismisses the report. Reports never hide content by themselves.
- **Removing an old version**: in the history, a moderator erases one old version for good ("Hapus versi ini", after a confirmation). Its title, body, and tags leave the database, the search index, and the caches; the history keeps when it was removed, and shows moderators who did it. Its author cannot do it alone, because that could hide abuse: they ask through a report ("Minta ke moderator"). The current version is edited, not removed. Backup files made before still hold the text, and so does Cloudflare's own 30-day recovery of the database.
- **Erasing for good**: `Hapus permanen` is a second step, only for something already deleted, for admins and moderators. The author, members, and visitors get the answer of something missing.
  - A post loses its body, title, reason of rejection, old versions, the comments under it (other people's too), the notes of its reports, notifications about it, and the tags that no other question has. A comment loses its text and the notes of its reports. The dialog says what goes and how many comments.
  - The answers under an erased question are other people's: they stay stored as they were, with their votes and points, and are not public, as under any deleted question. Only moderators open that page, to delete and erase an answer when needed. The dialog says so.
  - The emptied row stays, because votes, answers, and the accepted answer point at it; it holds who erased it and when, which `Dihapus` shows after everything else. It cannot be restored.
- **Closing**: a reason is required ("Pilih alasan menutup."); `duplicate` also needs the other question, which must be published and not this one: "Pilih pertanyaan lain yang sama." The page shows the reason and the link.
- **Tags** (`/app/moderasi/tag`): rename, describe, merge into another tag ("Pilih tag tujuan."), delete one that no question uses ("Tag masih dipakai pertanyaan."). A name has 2–35 characters ("Nama tag harus 2–35 karakter.") and is unique ("Nama tag sudah dipakai. Gabungkan kalau maksudnya sama.").
- **Moderators** (`/admin/moderator`): an admin adds or removes them. Making someone a moderator also approves the account, and the approval stays when the role ends.

### Limits against spam

| Action | Per account |
|---|---|
| Questions | 10 per day |
| Answers | 30 per day |
| Comments | 60 per day |
| Votes | 100 per day |
| Reports | 20 per day |

Over a limit (429): "Batas harian tercapai. Coba lagi besok." Turnstile is asked for each post from an account that is not approved, when its keys are filled in the settings: "Verifikasi gagal. Coba lagi."

## 10. The member's pages

The header of the public pages links admins to `/admin` ("Panel admin") and other moderators to `/app/moderasi` ("Moderasi").

Sidebar in `/app`: `Notifikasi` (the landing page), `Tulisan saya` (own posts by status), `Profil publik` (bio, handle, and the levels with their rights; "Bio paling banyak 300 karakter."), then, under `Moderasi`, `Antrean & laporan` and `Tag` for moderators. Admins also see `Pengelolaan` (`Ringkasan`, `Moderator`, `Pengguna`) and `Sistem` (`Pengaturan`, `Logo & aplikasi`, `Backup`).

- Opening `Notifikasi` marks what it lists as read. What the person can no longer open (a deleted post or comment, an unlisted question) is left out of both the list and the unread count, and stays unread if a moderator restores the post. Nobody is notified of their own action.
- The top bar shows the number of unread notifications and, for moderators, the number of waiting posts and open reports. These load with each page; nothing polls.
- `/admin` shows members, questions, posts waiting, open reports, and what setup still lacks: Google login that is off, public signup that is closed, signup with a password that is still open (members sign up with Google only), and "Turnstile belum diisi." While there is no tag it says how to make the first ones: by asking a question with tags, or by editing one.

## 11. Quota and scale

- Visitors: question data and lists come from a cache in the Worker (30 seconds), then from the Durable Object's memory, which is cleared on writes. Signed-in requests skip the Worker's cache, so people always see their own writes.
- Rows read by an uncached page, measured with 50,000 questions (`rows.test.ts` holds these limits): a list about 200, a question about 25, a tag at most 550, or 1,800 for `Ramai` and `Belum terjawab` of a tag with more than 500 questions, a search at most 1,600, similar questions at most 100 for each word typed. A view writes nothing.
- Estimate for 50,000 page views a day: 50,000 of 100,000 requests, and, with half of the views from a cache and most of the others questions, about 2M of 5M rows read.
- What would read a whole table is bounded. Of the posts that match a search only the newest 500 are ranked. A tag with more than 500 questions lists them in the order they were asked, and sorts only its newest 500 by `Ramai` and `Belum terjawab`. The sitemap and the totals on `/admin` are kept an hour for every 5,000 questions, through writes.
- One database serves one community. The target is up to 50,000 questions.

## 12. Decisions

User, 2026-12-24:

1. **A public community comes first.** A private mode for teams may follow.
2. **The name is UrunJawab**, on the branch `usecase/urunjawab`.
3. **Members sign in with Google only.** Admins keep a password. An admin sets this up with the starter's settings (Login Google, Google-only, Pendaftaran publik).
4. **Reputation has points and levels, and an admin can turn it off.**
5. **Posts of a new account wait for review** until its first one is approved.
6. **Text and code only.** Image upload may follow.
7. **Comments and votes also need an approved account**, so that new accounts cannot be made just to vote.
8. **Reputation is on by default, and an admin can also change the three thresholds.** The point values are fixed.
9. **Public profiles use their own handle**, because the starter username gives away the Gmail address.
10. **No view counts** in the first version.
11. **The levels are named Warga, Aktif, Tepercaya, and Penjaga.**

## 13. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | A visitor reads `/`, a question, a tag, a profile, and search; every write answers 401. |
| TC-02 | A new member's question is `pending`: 404 for visitors and other members, absent from lists, search, tag counts, and sitemap; its author and moderators see it. |
| TC-03 | Approving it publishes it and approves the account; the next question is published at once, while another waiting post stays waiting. |
| TC-04 | Rejecting needs a reason; the author sees it, and an edit returns the post to the queue. |
| TC-05 | A new account's fourth waiting post is refused; so are its comments and votes. |
| TC-06 | Title, body, comment, and tag limits answer with the messages of section 5. |
| TC-07 | A second answer by the same person, and an answer to a closed question, are refused. |
| TC-08 | Voting up, changing, and withdrawing keeps `vote_count`, `hot`, and the author's points right; a vote on one's own post is refused. |
| TC-09 | Only the asker accepts; changing the accepted answer moves the 15 points; accepting one's own answer gives none. |
| TC-10 | Deleting a post takes back its points and restoring returns them. |
| TC-11 | Each level's right is refused just below its threshold and allowed at it, and follows changed thresholds; thresholds out of order are refused. |
| TC-12 | With reputation off: no points on pages or in the API, downvotes and new tags open to approved members, editing others and closing only for moderators; turned on again, totals include what happened meanwhile. |
| TC-13 | An edit stores the replaced version; the author's quick edits do not; an edit of an old version answers 409. |
| TC-14 | An author cannot delete an answered question or an accepted answer; a moderator can, and can restore it. |
| TC-15 | Search finds words in titles and answers, one result per question, and never waiting or deleted posts; FTS operators in the query cause no error. |
| TC-16 | Similar questions come back for a title that shares words, at most 5. |
| TC-17 | HTML, `javascript:` links, and images in a body are never rendered as such. |
| TC-18 | Each notification kind reaches the right person, never the one who acted; one account cannot read another's. |
| TC-19 | A second open report by the same person is refused; a member cannot open the queue or reports (404). |
| TC-20 | Closing as a duplicate needs another published question. |
| TC-21 | Merging tags moves the questions without doubles and corrects the count. |
| TC-22 | Withdrawn approval: published posts stay, new ones wait, and editing, comments, and votes are refused. |
| TC-23 | Deleting an account keeps its posts as "Pengguna dihapus" and leaves other people's vote counts and points unchanged. |
| TC-24 | No public page or API contains a member's starter username or email. |
| TC-25 | A daily limit answers 429; a missing or failed Turnstile token refuses a new account's post when the keys are set. |
| TC-26 | A question with an answer has valid `QAPage` data and a canonical URL; an old slug redirects 301. |
| TC-27 | Viewing pages writes no rows. |
| TC-29 | A moderator removes an old version: its text is in no table, index, page, or cache; the time and the moderator stay. Its author and other members get 404, and the author is told how to ask. |
| TC-30 | Restoring a rejected or waiting post makes it rejected or waiting again, not published; one deleted by 0.1.1 waits for review. |
| TC-31 | While no tag exists, a new member asks without one; once there is a tag, a question needs one. Members without the right still cannot make a tag. |
| TC-32 | Erasing a deleted question, answer, or comment leaves its text in no table, index, page, or cache; answers of others stay and are public nowhere; votes, points, counts, and unread notifications stay right; the trace names who and when. Everyone but moderators gets 404 (a visitor 401), and so does a moderator for something not deleted or already erased. |
| TC-28 | Browser: ask, get approved, answer, vote, and accept, at desktop width and at 360 px. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.
