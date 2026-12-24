# WebSIAP flexible app grouping: tags and catalog filters

**Changed 2026-12-24 by the [public website](../website/SPEC.md) §3.1:** on `/`, pinned tags are the groups of the list, and tags are no longer filter links; `/?tag=` opens the whole page. Filtering stays in `/app/pasang`. What this file says about `/` (§4.3, `TC-06`) no longer holds.

**Status:** Approved by the user on 2026-12-16. [Plan](./PLAN.md) · [Handoff](../HANDOFF.md)

## 1. Scope

Replace the fixed 5-value `category` field on apps with flexible admin-managed **tags**:

- An app can belong to multiple tags (up to 10 per app), so it can appear under more than one group.
- Tags are managed by admins (`installer_tags`), each with a URL slug, Indonesian display name, icon, sort order, and a **Tampilkan sebagai filter** (`pinned`) flag.
- Only `pinned` tags that are attached to at least one visible published app appear as filter chips on the landing page (`/`) and member catalog (`/app/pasang`).
- All tags (pinned or not) appear on app cards as filter links (`/?tag=<slug>#aplikasi` on `/`) and searchable/clickable labels in `/app/pasang`.
- Admins can also create new tags directly while editing a release (defaulting to `pinned = false`, `icon = 'tag'`, `sort = 0`).

Out of scope: member-created tags, nested tag hierarchies, per-tag landing pages outside `/?tag=<slug>`, and editing starter files.

## 2. Roles and access

| Role | Sees | Changes |
|---|---|---|
| Visitor / Member | Public catalog tags attached to visible offered releases (`GET /api/releases`, `/`) | Nothing |
| Admin | All tags with usage counts (`GET /api/admin/tags`), release tag assignments | Create, edit, and delete tags; assign tags to releases |

Access is enforced by the starter's `/api/admin/**` middleware and checked inside the Durable Object for ownership/existence. Unknown tag slugs on single-tag endpoints return `404`.

## 3. Data model

Migration `installer_0007_tags` (append-only):

### `installer_tags`

- `slug TEXT PRIMARY KEY CHECK(length(slug) BETWEEN 1 AND 40)` — lowercase URL slug (`^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`)
- `name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40)` — display label
- `icon TEXT NOT NULL DEFAULT 'tag' CHECK(length(icon) <= 40)` — key from `APP_ICONS`
- `sort INTEGER NOT NULL DEFAULT 0`
- `pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0, 1))` — UI: "Tampilkan sebagai filter"
- `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` (ISO UTC timestamps)

### `installer_app_tags`

- `usecase TEXT NOT NULL REFERENCES installer_apps(usecase) ON DELETE CASCADE`
- `tag_slug TEXT NOT NULL REFERENCES installer_tags(slug) ON DELETE CASCADE`
- `sort INTEGER NOT NULL DEFAULT 0`
- `PRIMARY KEY (usecase, tag_slug)`
- Index `installer_app_tags_tag (tag_slug, usecase)`

### Legacy migration

`installer_0007_tags` seeds the 5 previous categories (`keluarga`, `pribadi`, `usaha`, `komunitas`, `pendidikan`) into `installer_tags` with `pinned = 1` and their existing icons and sort order (`10..50`), and copies any non-null `installer_apps.category` into `installer_app_tags`. The old `installer_apps.category` column remains untouched in SQLite (SQLite migration compatibility) and is unused by application code.

### Caching

`apps`, `tags`, and `notes` are read-mostly inside `Db` and cached in DO memory via `WeakMap<SqlStorage, ...>`, invalidated synchronously on every write to `installer_apps`, `installer_tags`, `installer_app_tags`, or `installer_release_notes`.

## 4. Features

### 4.1 Admin tag management (`/admin/tag`, `/api/admin/tags`)

- **List** (`GET /api/admin/tags`): returns all tags ordered by `sort ASC, name ASC`, each with `appCount`.
- **Create** (`POST /api/admin/tags`): accepts `{ name, slug?, icon?, sort?, pinned? }`. If `slug` is omitted, derives it with `slugifyTag(name)`.
  - Empty or un-sluggable name → `400` (`Isi nama tag (maks. 40 karakter) dengan huruf atau angka.`).
  - Invalid slug format → `400` (`Kode tag hanya boleh huruf kecil, angka, dan tanda hubung.`).
  - Duplicate slug → `409` (`Tag dengan kode ini sudah ada.`).
  - Invalid icon → `400` (`Ikon tag tidak valid.`).
- **Update** (`PUT /api/admin/tags/:slug`): updates `name`, `icon`, `sort`, `pinned` (`slug` is immutable once created).
  - Missing tag → `404` (`Tag tidak ditemukan.`).
- **Delete** (`DELETE /api/admin/tags/:slug`): deletes tag and cascades `installer_app_tags`. UI warns via `ConfirmDialog` when `appCount > 0`.
  - Missing tag → `404` (`Tag tidak ditemukan.`).

### 4.2 Assigning tags in release editor (`/admin/rilis`, `PUT /api/admin/releases/:usecase`)

- `AppInput` and `AppSettings` use `tags: string[]` (ordered tag slugs, deduplicated, optional in payload defaulting to `[]`).
- More than 10 tags → `400` (`Maksimal 10 tag per aplikasi.`).
- Unknown tag slug → `400` (`Tag "<slug>" tidak ditemukan.`).
- In `ReleaseEditorSheet`, admins can toggle/select existing tags or type a new tag name to queue and create it (`pinned: false`, `icon: 'tag'`, `sort: 0`) on save.

### 4.3 Landing page (`/`) and member catalog (`/app/pasang`)

- `Catalog` (`GET /api/releases`) returns `{ releases: Offer[], tags: PublicTag[] }`, where `Offer.tags` is `string[]` and `Catalog.tags` contains only tags attached to at least one visible offered release, ordered by `sort ASC, name ASC`.
- **Filter chips**: show `Semua` plus every `pinned` tag in use when more than one pinned tag is in use (or when an active tag filter is selected, including an unpinned `?tag=<slug>`).
- **Landing URL**: `/?tag=<slug>#aplikasi` (also accepts legacy `?kategori=<slug>` query parameter as fallback). Unknown tag slugs fall back to showing all apps.
- **App cards**: render each app's tags as filter links (`/?tag=<slug>#aplikasi`) on `/`, as badges on `/app/pasang` cards, and as clickable filter chips in the `/app/pasang` detail drawer.
- **Member search**: `/app/pasang` search matches app `title`, `usecase`, `description`, and attached tag names/slugs.

## Decisions

1. **2026-12-16 (User + Agent):** Use a single flexible tag model (`installer_tags` + `installer_app_tags`) instead of separate `category` + `tags`. One app can belong to multiple tags.
2. **2026-12-16 (User + Agent):** Name the catalog filter toggle **"Tampilkan sebagai filter"** in the UI (`pinned` in code) instead of "featured", avoiding collision with app `featured` ("Unggulan").
3. **2026-12-16 (User + Agent):** Limit to **10 tags per app**; no hard cap on pinned filter tags.

## Acceptance

| ID | Check |
|---|---|
| `TC-01` | Migration `installer_0007_tags` seeds the 5 legacy categories as `pinned = 1` tags and migrates existing `installer_apps.category` values into `installer_app_tags`. |
| `TC-02` | Admin can create, update (`name`, `icon`, `sort`, `pinned`), and delete tags via `/api/admin/tags`; invalid inputs (`400`), duplicate slugs (`409`), missing tags (`404`), and member callers (`403`) are rejected with Indonesian messages. |
| `TC-03` | Deleting a tag cascades `installer_app_tags` and invalidates DO memory cache immediately. |
| `TC-04` | `PUT /api/admin/releases/:usecase` saves up to 10 deduplicated tags, rejects > 10 tags or unknown slugs (`400`), and leaves `tags` accessible in `GET /api/releases` and `GET /api/admin/releases`. |
| `TC-05` | `GET /api/releases` returns only tags attached to visible offered releases, sorted by `sort ASC, name ASC`. |
| `TC-06` | Landing page (`/`) renders pinned filter chips (`/?tag=<slug>#aplikasi`) once 2+ pinned tags are in use, filters apps across multiple tags, supports clicking/visiting unpinned `?tag=<slug>`, accepts legacy `?kategori=<slug>`, and falls back to all apps on unknown tags. |
| `TC-07` | Member catalog (`/app/pasang`) filters by pinned/unpinned tags and searches across tag names; Admin `/admin/tag` and `/admin/rilis` work at desktop and 360px widths. |
