# Blog domain model

Status: from the reviewed [SPEC.md](SPEC.md) and the design review of 2026-12-06. Confidence marks: **S** specified
(SPEC or a decision of the user), **I** inferred, **O** open.

## 1. Purpose and scope

How one author's writing becomes public: posts and pages, their classification, their images, when they become
visible, and how an AI agent takes part. Out of scope: comments, readers' accounts, several authors, revisions.

## 2. Model summary

The **author** (any admin account) writes **posts** and **pages** in Markdown, in the admin or through an **agent**.
Each starts as a draft. Publishing gives it a `published_at`; it becomes **visible** when that instant has passed, so
a future date schedules it. Posts belong to at most one **category** and up to ten **tags**. **Media** are images in
R2 that content refers to by id; an image is served to visitors only while visible content uses it. **Settings** name
the author, choose the appearance presets, and fix the time zone in which every date is shown and grouped.

## 3. Glossary

| Term | Definition | Synonyms / notes | Conf. |
|---|---|---|---|
| Author | The person who writes; shown from `blog.authorName`/`blog.authorBio`, not from an account. | penulis. Several admin accounts may exist; all act as the author. | S |
| Post | A dated piece of writing at `/p/:slug`. | artikel, tulisan. Not "entry" (Ruang CMS). | S |
| Page | An undated static text at `/<slug>`, optionally in the menu. | halaman. | S |
| Draft | Content with status `draft`. Never public. | | S |
| Published | Status `published`. Not by itself public. | terbit | S |
| Scheduled | Published with `published_at` in the future. A derived state, not a stored status. | terjadwal | S |
| Visible | Published and `published_at` ≤ now. The one rule for every public surface. | tampil, publik | S |
| Category | One optional topic of a post. | kategori | S |
| Tag | A free label; created by typing it. | | S |
| Media | An uploaded image: R2 bytes plus a row with alt text. | gambar | S |
| Use | A content item referring to media, by cover or by `/media/<id>` in its body. | dipakai oleh | S |
| Preset | A named appearance choice (layout, accent, font, color scheme). | | S |
| Agent | An AI app connected through the starter's MCP, acting as an admin account. | AI agent | S |
| Grant | One approved MCP connection with its scopes. | koneksi | S |
| Upload ticket | A single-use, 10-minute secret that lets an agent send one image's bytes. | tiket | S |

## 4. Actors and roles

| Actor | Responsibility | Conf. |
|---|---|---|
| Admin (author) | Writes, publishes, deletes, manages media, settings, and MCP grants. | S |
| Agent | Acts for one admin through a grant: reads, writes, publishes, schedules, adds images, changes presets. Never deletes. | S |
| Visitor | Reads visible content, the feed, and search. Anonymous. | S |
| Member account | Exists in the starter only; has nothing in the blog, cannot use blog tools. | I |

## 5. Domain concepts

- **Entities:** Post, Page, Category, Tag, Media.
- **Value objects:** Slug, Markdown body, alt text, UTC instant, time zone.
- **Reference data:** the preset values and the three time zones (settings `select` options).
- **Transient:** upload ticket (memory only, never backed up).
- **Events:** published, unpublished, scheduled time reached (no write happens; visibility is computed), media
  uploaded, media imported.
- **Derived:** visibility, scheduled state, excerpt fallback, reading time, a category's or tag's public existence
  (has a visible post), a media item's servability (used by visible content), archive month (in `blog.timeZone`).

## 6. Relationships

```mermaid
erDiagram
  CATEGORY |o--o{ POST : classifies
  POST }o--o{ TAG : "is labelled"
  POST }o--o| MEDIA : "has cover"
  POST }o--o{ MEDIA : "uses in body"
  PAGE }o--o{ MEDIA : "uses in body"
```

| Relationship | Meaning | Conf. |
|---|---|---|
| Post → Category `0..1` | Deleting the category leaves the post uncategorized. | S |
| Post ↔ Tag `0..10` / `0..*` | Deleting a tag removes it from its posts. | S |
| Content → Media (uses) | Recomputed from cover and body on every save; blocks deleting the media. | S/I (stored as rows: I) |
| Upload ticket → account | A ticket belongs to the account that asked for it. | S |

## 7. Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft: create
  Draft --> Published: publish (sets published_at if empty)
  Published --> Draft: unpublish (keeps published_at)
  Published --> Published: change published_at
  note right of Published
    Visible when published_at <= now,
    otherwise Scheduled
  end note
```

Same lifecycle for pages. Deletion is an admin action from any state (not for agents). Media has no lifecycle beyond
exist/deleted; deletion is refused while any content uses it.

## 8. Rules and invariants

1. Only visible content reaches visitors: public pages, feed, sitemap, search results, `/media/<id>`. (S)
2. Every write carries the `updated_at` it read; a different current value refuses the write with 409. (S)
3. Post slugs are unique among posts; page slugs are unique among pages and never equal a file route's first segment. (S)
4. A category or tag without a visible post has no public page and is left out of the sitemap and sidebar. (S)
5. Media used by any content, in any status, cannot be deleted. (S)
6. Every stored image passes the byte check (JPEG, PNG, WebP, GIF, AVIF) and is at most 5 MB, whatever its path in. (S)
7. An upload ticket stores at most one image, within 10 minutes, for an account that is still an active admin. (S)
8. URL import follows only `https`, at most 3 redirects, 10 seconds, 5 MB. (S)
9. Agents cannot delete, rename or delete taxonomy, reorder the menu, or change settings beyond the presets. (S)
10. Dates are stored in UTC and shown, entered, and grouped in `blog.timeZone`. (S)
11. Raw HTML in Markdown never renders; images render only from `/media/<id>`. (S)

## 9. Workflows

- **Write and publish (admin):** draft → save (409 on stale) → preview at `/pratinjau/:id` → publish now or at a set
  time → visible at `/p/:slug` when the time comes.
- **Write and publish (agent):** `blog.settingsGet` and `blog.categoriesList` → optional image (ticket + `curl`, or URL
  import) → `blog.postSave` → `blog.postPublish` (optionally with `published_at`) → reports the public link.
- **Image by ticket:** ticket issued → bytes posted with the ticket → ticket redeemed first → admin rechecked → R2
  object, then media row (object removed if the row fails) → `{ id, url }`.
- **Restyle:** admin settings or `blog.appearanceSet` → every public page within its cache time (60 s).

## 10. Boundaries

One plugin, `blog`. The starter owns accounts, sessions, MCP grants and transport, settings storage, the brand, and
backups. No separate bounded contexts are warranted.

## 11. Open questions and assumptions

- (O) Accent color values and font stacks: chosen in PLAN Phase 4.
- (I) Content–media uses are stored as rows, rewritten on each save, rather than parsed at delete time.
- (I) A page's `published_at` follows the same scheduling rule as a post's, though pages show no date.
- (I) Several admin accounts all count as the one author; nothing records which admin wrote what beyond the starter's
  `updated_by` on settings.

## 12. Traceability

SPEC §1 (content, visibility), §2 (public site, preview), §4 (settings), §5 (MCP, tickets, import), §8 (acceptance).
Decisions from the 2026-12-06 review: names, `/p/:slug`, slug change with warning, `/pratinjau/:id`, browser
downsizing, `blog.timeZone`, full-body feed, hidden empty taxonomy, MCP scope, ticket upload, URL import, presets-only
settings for agents.
