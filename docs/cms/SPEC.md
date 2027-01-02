# Ruang CMS: schema-driven content and templates

Status: §1 to §6 are built. §7 is a draft (2027-01-02): the user approved its audience, order, and block approach, and answered its open questions; the details marked "proposed" wait for review. Where §7 differs from an earlier section, §7 wins once its phase in [PLAN.md](PLAN.md) is done.

## Goal

Ruang is for a **site owner who is not technical**. The owner fills, arranges, and publishes a complete site without seeing JSON, and benchmarks it against WordPress with ACF Pro. The JSON documents below stay as the format underneath: for import and export, for developers, and for AI clients.

An administrator defines a content type in a JSON file. Ruang adds a list and editor for that type without a code change or deploy. An administrator, or an AI client acting for one through MCP, can also draft a public template without a deploy. The administrator previews it before publication.

Ruang keeps Hono SSR, React admin, and SQLite in the starter's Durable Object. All CMS behavior belongs in `src/features/cms/` or project extension files. R2 stores media bytes only. Ruang does not install Payload, offer a free-form drag-and-drop page builder, or execute code from content or templates. Owners compose pages from ready-made blocks (§7.4).

## 1. Content type definitions

A content type definition is a JSON document that describes a record and its admin form. Ruang owns this format. It does not accept arbitrary standard JSON Schema, executable hooks, or external references.

```json
{
  "formatVersion": 1,
  "id": "produk",
  "label": "Produk",
  "titleField": "nama",
  "fields": [
    { "name": "nama", "type": "text", "label": "Nama", "required": true, "public": true },
    { "name": "harga", "type": "integer", "label": "Harga (Rp)", "min": 0, "public": true },
    { "name": "foto", "type": "image", "label": "Foto produk", "public": true },
    { "name": "deskripsi", "type": "markdown", "label": "Deskripsi", "public": true }
  ]
}
```

- `formatVersion` identifies the file format. A separate server-issued `schemaVersion` identifies the active revision of that content type.
- The type ID and field names are stable keys. Labels can change. Field order controls form order. `titleField` must name a text field.
- `public: true` allows a field in public template data. Fields are private by default. A relation does not expose fields from its target by itself.
- The initial field catalog is text, textarea, Markdown, integer, boolean, date, select, image, and single relation. A relation stores the stable ID of an entry in a named type.
- Each field type accepts only its documented properties. The server rejects unknown keys, duplicate names, invalid defaults, and invalid relation targets. The type contract sets finite limits on sizes and field counts.
- Entry identity, slug, parent, revisions, timestamps, and publication state belong to Ruang. They do not appear as custom field names.

### Definition contract

Top-level keys are `formatVersion` (must be `1`), `id`, `label`, `singular` (optional: what one entry is called, as in “Tambah produk”; the label in lowercase when absent), `titleField`, `hierarchical` (optional boolean), and `fields`. Any other key is rejected.

- `id` matches `^[a-z][a-z0-9-]{0,39}$`. A field `name` matches `^[a-z][a-z0-9_]{0,39}$`.
- `label` is a non-empty string, for the type and for each field.
- `fields` holds 1 to 50 fields.
- These field names are reserved: `id`, `slug`, `parent`, `status`, `revision`, `created_at`, `updated_at`, `published_at`.

Every field accepts `name`, `type`, `label`, `required`, `public`, `help` (optional: a hint under the input, at most 300 characters), and `showIf` (optional, below). Each type adds only these properties:

| Type | Extra properties | Rules |
|---|---|---|
| `text` | `maxLength`, `default` | |
| `textarea` | `maxLength`, `default` | |
| `markdown` | `maxLength` | Rendered without raw HTML. |
| `integer` | `min`, `max`, `default`, `format` | `min` ≤ `max`. `default` is an integer within the bounds. `format` may only be `rupiah`: the value shows as “Rp 85.000”, and stays a plain integer. |
| `boolean` | `default` | `default` is `true` or `false`. |
| `date` | `default` | |
| `select` | `options`, `default` | `options` is a non-empty list. `default` is one of the options. |
| `image` | none | Refers to a media record. |
| `relation` | `target`, `onDelete` | `target` names an existing type. `onDelete` is `restrict` or `clear`. A required relation cannot use `clear`. |

`showIf` is `{ "field": "<name>", "value": <option or boolean> }`: the field shows only while that field holds that value. The named field is a `select` or `boolean` field earlier in `fields` that has no `showIf` itself; the title field has none. An empty `boolean` counts as `false`. A hidden field keeps its value, is not required, and is left out of everything visitors get: pages, lists and archives, the public content API, the feed, the sitemap, the share description and image, media access, and the entry preview.

`singular`, `help`, `showIf`, and `format` came with 0.6.0. They are optional: every definition, draft, and file that worked before still does.

Limits (set in Step 1.1, `src/features/cms/content-types/contract.ts`):

- A definition is at most 64 KB, measured as Ruang stores and exports it (keys in Ruang's order, labels trimmed).
- One entry revision's custom data is at most 256 KB.
- A label, for the type or a field, is at most 100 characters.
- `maxLength` defaults to 200 for `text`, 2,000 for `textarea`, and 20,000 for `markdown`. Its maximum is 2,000, 20,000, and 100,000.
- A `select` field has 1 to 100 distinct options. Each is a non-empty string of at most 200 characters.
- An `integer` bound or default is a safe integer. A `date` default is a valid `YYYY-MM-DD` date. A `text` or `textarea` default fits its `maxLength`.

- `"hierarchical": true` lets each entry have an optional parent entry of the same type. Its public path is the slug chain from the root (`/about/team`). The server rejects a missing parent and a parent that would create a cycle. An entry with children cannot be deleted.

### Slugs

- Ruang suggests a slug from `titleField` when the editor leaves it empty. The editor can change it.
- Slug and parent belong to the revision, like field data. A draft can change them without changing the live URL. The URL changes when that draft is published.
- A slug is unique per type, or among siblings with the same parent in a hierarchical type. A save checks the slug against the drafts and published revisions of other entries in that scope, and publish checks again. A conflict returns a field error and changes nothing.
- A slug has lowercase letters, digits, and single hyphens, and at most 160 characters.
- A root entry (every entry of a type that is not hierarchical) cannot use a first path segment of the starter or another plugin: `admin`, `api`, `app`, `assets`, `login`, `mcp`, `media`, `notes`, `oauth`, or `setup` (`RESERVED_SEGMENTS` in `src/features/cms/entries/contract.ts`). Segments with a dot, such as `.well-known`, are not valid slugs anyway.

### Relations

- A relation field sets `onDelete`. `restrict` (the default) blocks deletion of a target that a draft or published revision still references. `clear` removes the reference in the same write: the referencing entries get a new draft and, if published, a new published revision without it. History keeps the old value.
- The public renderer treats a relation whose target is missing or unpublished as absent. It does not show the target's draft.

### Deleting entries

An administrator can delete an entry. Deletion removes the entry and its revisions in one write, after the relation and children rules above. It needs `expectedRevision` like other writes.

### Import and activation

Administrators import and export JSON files. The database stores the active definition and its version history. A file in a repository is not a second live source. Ruang does not import files automatically at startup.

Import starts with a dry run, which reports changes and conflicts without writing. Activation checks the expected schema version and repeats the compatibility checks before it writes. A stale dry run cannot authorize a change against a newer schema.

The server checks active drafts and published entries, plus bindings in published templates. A compatible change can activate without a migration. Adding an optional field, changing a label, and reordering fields are examples. Adding a required field, or making a field required, is rejected while a draft or published entry has no value for it. A rename, deletion, or type change that affects existing data requires an explicit migration (below). Until Phase 5 delivers migrations, activation rejects these changes. A new rule cannot invalidate a published entry at activation. Ruang does not silently remove unknown or incompatible values. Old revisions retain the schema version that describes their data.

Restoring an entry revision from before a change copies what still fits the active definition into a new draft. A field that is gone, or whose old value no longer fits, is left out and the answer names it. If that would leave a required field empty, the restore is refused and names the field.

### Schema migrations

A migration changes a content type and its existing data together. A person or an AI client writes it as a draft. Only an administrator activates it, in the browser admin.

```json
{
  "formatVersion": 1,
  "type": "produk",
  "baseSchemaVersion": 4,
  "definition": { "...": "the complete new definition" },
  "operations": [
    { "op": "rename", "from": "nama", "to": "judul" },
    { "op": "changeType", "field": "harga", "to": "integer", "convert": "digits" },
    { "op": "require", "field": "kategori" },
    { "op": "remove", "field": "kode_lama" }
  ],
  "values": {
    "41": { "draft": { "harga": 85000 }, "published": { "harga": 80000 } },
    "57": { "both": { "kategori": 3 } }
  }
}
```

- A migration draft belongs to one content type and names the `baseSchemaVersion` it starts from. It holds the complete new definition, ordered operations, and per-entry values.
- The operations are `rename` (move a value to a new name), `remove` (drop a field; history keeps the old values), `changeType` with one of a fixed list of converters, and `require` (make a field required, with an optional default). A difference between the old and new definition that no operation explains is an error.
- A converter is a named, deterministic rule, such as `digits` for text to integer. It cannot run code. Step 5.1 sets the list. Turning plain text into Markdown is a converter too, so that conversion is always explicit.
- `values` supplies a value for an entry where a converter fails or a required field has no value. A value applies to the entry's working draft, its published revision, or both. Each value must pass the new definition.
- A rename also rewrites the bindings that name the field in the type's templates. For any other change that breaks a published binding, the migration includes the new template revisions.

A migration dry run writes nothing. It reports the affected entries with their values before and after, every value that fails conversion or validation, the entries that still need a value, and the templates that change. Activation needs a dry run with no failures.

Activation takes the migration draft's revision and the expected schema version. It repeats the dry run inside the write and refuses with a conflict if the schema, an affected entry, or a template changed since then. In one write it adds the new schema revision, a new revision for each affected entry's draft and published revision, and the new template revisions. Old revisions keep the schema version that describes their data. Undoing a migration means activating a reverse migration. Step 5.1 limits the number of entries one migration may change, so that activation fits in one write.

### Migration contract

- Converters (Step 5.1): `digits` (text, long text, or select to integer: `85000`, `85.000`, `Rp 85.000`; words or decimals fail), `text` and `textarea` (any value as text), `markdown` (plain text to Markdown, with Markdown characters escaped), `date` (`YYYY-MM-DD` or `DD/MM/YYYY`), `boolean` (`ya`/`tidak`, `true`/`false`, `1`/`0`), and `select` (text that is one of the new options).
- One migration rewrites at most 1,000 entries and at most 8 million characters of their stored values (draft and published), and holds at most 50 operations, in a document of at most 512 KB. The dry run says when a limit is passed, and the type form says so before the owner starts. Memory is what runs out, not the row quota. Measured in local workerd (2027-01-02), for one save from the form that removes a field and turns a text price into a number:

  | Entries × characters each | Summary | Save | Rows read | Rows written |
  |---|---|---|---|---|
  | 200 × 1,000 | 0.02 s | 0.05 s | 8,000 | 1,100 |
  | 1,000 × 1,000 | 0.7 s | 1.5 s | 40,000 | 5,500 |
  | 1,000 × 5,000 | 1.2 s | 3.4 s | 40,000 | 5,500 |
  | 2,000 × 1,000 | 3 s | 8 s | 79,000 | 11,000 |
  | 500 × 20,000 | 9 to 25 s | 17 to 34 s | 20,000 | 2,800 |

  On the Free Plan (5M rows read and 100k written a day) a save at the limit costs under 1% of the reads and about 6% of the writes. Splitting a larger change into batches would need the type to hold two shapes at once, so it is not offered.
- The dry run also returns a token: a fingerprint of the schema version, the draft revision, and the revisions of the type's entries and templates. Activation takes the draft revision, the expected schema version, and that token. It refuses with a conflict when any of them changed, including an entry saved or created after the dry run.
- An entry whose published revision is also its draft gets one new revision when both values agree. Otherwise it gets a new published revision and a new draft on top. Both have action `migrate` and the new schema version. Templates get new revisions the same way.
- `templates` in the document gives new layouts by template ID. Without one, a template's bindings follow the renames. Either way, the result must pass the new definition.
- Migration drafts are saved from the admin (`/admin/migrations`) or the MCP tool `cms.migrations_save_draft`. Only the admin screen activates them.

## 2. Admin, storage, and publication

A generic admin route lists content types and opens their entry lists and editors. The editor reads the active definition and chooses existing React controls by field type. It displays Indonesian labels and errors. The admin shows field errors at the affected inputs and retains edits after rejection.

The Durable Object owns the write rules. The server makes sure that every write matches the active schema, regardless of the caller. Authentication and authorization remain separate from field validation. All CMS writes use plugin `write(...)` RPC wrappers and the backup lock.

SQLite uses fixed tables for content types, schema revisions, entries, and entry revisions. Entry revisions store custom data as JSON. The database keeps identity and routing fields outside that JSON. Ruang does not create tables or columns for individual content types.

- An entry has a working draft and can have a separate published revision. Saving a draft does not change public data or its URL.
- A save or publish supplies `expectedRevision`. A stale write returns a conflict without changing the entry. Publish also applies the active schema and checks references before it changes the published revision.
- Unpublish removes the public revision from live reads. It preserves the draft and history. Restoring a past revision creates a new draft and does not publish it.
- Only authorized administrators can preview drafts. Public routes cannot opt in to draft reads with a query parameter. Preview responses use `no-store`.
- Media metadata and references stay in SQLite. Media bytes stay in R2. The admin cannot delete media that active drafts or published revisions still use. A rollback reports missing dependencies rather than publishing a broken revision.
- The public media route serves an object only when a published revision references it through a public field. Other media is served only to administrators, with `no-store`. An anonymous request for such media gets 404, like a missing object, so a guessed media ID does not expose a draft image or reveal that it exists.

Media limits (Step 1.3): images only, JPEG, PNG, WebP, GIF, or AVIF, at most 5 MB. The server reads the type from the file's first bytes and ignores the declared type, so SVG and renamed HTML are refused. Public media is served at `/media/:id` with a 5-minute cache. Administrators read any media at `/api/admin/media/:id/file` with `no-store`.

A SQL backup covers CMS definitions, entries, revisions, templates, and media metadata. It does not include R2 bytes. [RECOVERY.md](RECOVERY.md) covers the bucket and the check that compares records with objects.

The first version keeps every revision, and the backup dump includes all of them. The type contract limits the size of a single revision. Revisit retention once real backup sizes are known.

## 3. Public templates

A template is a JSON document that describes a public view. The content type defines the data. The template defines how a view displays that data. A type can have separate list and detail templates.

```json
{
  "formatVersion": 1,
  "id": "produk-detail",
  "source": { "type": "produk", "view": "detail" },
  "layout": {
    "type": "grid",
    "props": { "columns": 2, "gap": "lg" },
    "children": [
      { "type": "image", "bind": { "image": "entry.foto" } },
      { "type": "heading", "bind": { "text": "entry.nama" } },
      { "type": "markdown", "bind": { "source": "entry.deskripsi" } }
    ]
  }
}
```

The renderer supports small elements such as section, stack, grid, heading, text, image, link, Markdown, and list. Developer-owned components can extend the catalog for behavior such as a gallery. Each element defines its allowed props, bindings, and children. Layout props use named values or bounded values, not raw CSS.

A binding is a typed reference to data supplied by the server. A template can test field presence and repeat a bounded list. It cannot execute expressions, JavaScript, raw HTML, SQL, or network requests. The server supplies only published fields approved for public use. It supplies the same public field set to an authorized preview, with draft values where applicable. Private fields and raw relation records do not enter the renderer.

The server makes sure that bindings name existing fields with compatible types. It also enforces limits on tree depth, node count, and list size. It escapes text, checks URL schemes, and renders Markdown without raw HTML. Invalid templates never replace the last good published revision.

An administrator imports or edits a template draft, previews it with sample data or an entry, and publishes it explicitly. Template revisions are independent from entry revisions. Restoring a template does not change entry content.

### Template contract

- Nodes: `section` (width), `stack` (gap, `frame` for a border around it), `grid` (columns 1 to 4, gap), `heading` (level 1 to 3), `text` (tone, size, format `date`, `number`, or `rupiah`), `image` (ratio, rounded), `link` (`look: "button"` draws it as a button in the accent color), `markdown`, `list` (limit, columns, gap, order `newest`, `oldest`, or `title`, and `cards`: each item in a bordered card, side by side as far as there is room, whatever `columns` says), `badge`, `button` (a fixed `href`), and `breadcrumb`. Each node lists its props with named or bounded values. An unknown node, prop, or key is an error.
- Bindings: a detail template binds `entry.<public field>`, `entry.url`, and `list.url` (where the type’s list is, `/` while it is the home page or the type has no list). A hierarchical type adds the lists `entry.ancestors` and `entry.children` (`title`, `url`). A list template binds `items`; inside a `list`, `item.<public field>` and `item.url`. A detail template of a type that public relation fields point to also binds the list `related.<type>.<field>` (a category's articles: `related.artikel.kategori`). The list bound to `items`, or the first `related` list, is split into pages of its `limit` (`?halaman=2`). A binding names a path, never an expression. Its kind must fit the node: an `image` binds an image field, and a `markdown` node binds a Markdown field. `when` names a path, and the node renders only when that value is present.
- A relation renders as the title and URL of its target, and only when the target is published. An image renders as `/media/:id`.
- Limits: 200 nodes, depth 8, 48 list items, 500 characters of fixed text, and the same 64 KB file limit as definitions.
- URLs: a relative path (`/x`, not `//x`), `https:`, `http:`, or `mailto:`. They are checked when a template is saved and again when it renders.
- Markdown uses `markdown-it` with raw HTML off and Markdown images off (images come only through image fields). Links pass the same URL rule.
- A schema change that would break a published template's binding is a dry-run conflict. The schema activation is refused, so the published revision stays good.
- Preview: `GET /api/admin/templates/:id/preview?entry=&revision=`. It shows the draft layout with draft entry values, needs an admin session, and answers `no-store` and `noindex`.

## 4. AI access through MCP

The starter's `mcp` plugin ([MCP specification](../mcp/SPEC.md)) gives AI clients access. Ruang adds no credential, token table, or API of its own for agents.

- The CMS declares tools in `src/features/cms/tools.ts`. The MCP server offers only declared tools, so the list of tools is the whole permission boundary for agents.
- Every CMS tool has `access: 'admin'`. It runs in the Worker as the user who consented, after the CMS `contract.ts` parsers, and calls the same `Db` RPC methods as the admin routes. The same schema checks, `expectedRevision` conflicts, and draft rules apply.
- Read tools need the `mcp:read` scope: list and read content types, entries (draft and published), templates, route bindings, and migration drafts, and dry-run a content type definition or a migration.
- Write tools need the `mcp:write` scope. They only save an entry draft, a template draft, or a migration draft. Saving a draft never changes public data or the active schema.
- No tool publishes, unpublishes, restores, deletes, activates a schema or a migration, changes a route binding, uploads or deletes media, or manages accounts or settings. An agent that acts for an administrator still cannot do these things. They stay in the browser admin.
- A tool returns only what the admin API returns, with Indonesian error messages. A result that would exceed the MCP size limit returns a paged result or an error.
- The starter's MCP rules handle the credential. An administrator enables MCP and allows each client. Each user consents to a client, with read-only access by default. Access tokens rotate through refresh tokens. A user revokes a connection at `/app/mcp`, and an administrator can revoke every connection. These grants are separate from login sessions.

## 5. Routes and the legacy feature

The CMS plugin owns route bindings between published templates and public paths. A binding is the explicit assignment of a path pattern to a view. Templates do not register routes by themselves. The route patterns are a collection list, a detail route with `:slug`, and, for a hierarchical type, a detail route with `*path` that matches the slug chain. Public lookups use only published entries and templates.

Bindings live in the database, so the CMS plugin's public fallback (`routes/public/[...path].tsx`) serves them. File routes of every plugin answer first, so a binding can never shadow them. Activation rejects a pattern that a file route already serves, because the binding would never answer. It also rejects a pattern that overlaps another binding. A prefixed `*path` pattern, such as `/layanan/*path`, does not overlap the root `/*path`: no root page can take the slug `layanan` while it is bound (§7.1). The fallback resolves bindings in a fixed order: exact paths, then `:slug` patterns, then `*path` patterns. A request that no binding matches goes on to the 404 page.

### Replacing the legacy feature

Ruang CMS has no production data. The generic model replaces the current article, category, and page features without moving their data. There is no data cutover, no recovery path for legacy content, and no period with two writers. The legacy features stay active during development only so that the site keeps working until bindings can serve it.

The replacement removes the legacy routes, admin pages, and RPC methods. The applied migrations `cms_0001_posts`, `cms_0002_categories`, and `cms_0003_pages` stay in the code, because a database that applied them refuses to start without them. A new append-only migration drops their tables. Local development data is reset or seeded again.

Every database, fresh or upgraded, starts with built-in article, category, and page types, their published templates, and their bindings. An administrator can change them like any other type. They keep the behavior the legacy features have:

| Behavior | Requirement for the built-in types |
|---|---|
| `/` and `/posts/:slug` | Bindings serve both URLs. These are file routes today: the replacement removes the files so that bindings can serve the paths. |
| Page paths and breadcrumbs | The page type is hierarchical and has a `*path` binding. A draft ancestor hides its descendants. |
| Draft posts and pages | Drafts stay off the public site. |
| Category references | The article's category relation uses `onDelete: "clear"`. Deleting a category leaves its articles uncategorized. |
| Pages with children | A page with children cannot be deleted. |
| Admin access | Editing and preview stay behind the starter's admin authorization. |

The built-in types are `kategori`, `artikel`, and `halaman` (hierarchical), defined in `src/features/cms/builtin.ts` and seeded by `cms_0008_builtin_types`. Their templates are `artikel-daftar` on `/`, `artikel-detail` on `/posts/:slug`, and `halaman-detail` on `/*path`. `cms_0009_drop_legacy` drops the legacy tables. A type with a `/*path` binding cannot use, at its root, the first segment of another binding (`posts`), because that binding would shadow the entry. This replaces the legacy list of reserved page slugs.

## 6. Acceptance

| ID | Observable result |
|---|---|
| CMS-01 | An admin imports a new type and edits its entries in a generated form without a deploy. |
| CMS-02 | The API rejects invalid data, stale edits, slug conflicts, and deletion of a restricted relation target. The saved entry does not change. |
| CMS-03 | A draft edit stays private. Publish replaces the live revision. Restore creates a draft. |
| CMS-04 | An incompatible schema or stale activation fails without changing live data. |
| CMS-05 | A template change restyles a list and a detail view without a deploy or content edit. |
| CMS-06 | Anonymous preview, private bindings, raw code, unknown nodes, and invalid URLs cannot reach the public renderer. Anonymous requests cannot fetch draft-only media. |
| CMS-07 | On a fresh installation, the built-in article, category, and page types serve `/`, `/posts/:slug`, and page paths with the behavior in §5. The legacy tables, routes, and RPC methods are gone. |
| CMS-08 | An MCP client with an administrator's write grant can save an entry or template draft. The live site does not change. No CMS tool publishes, deletes, activates a schema, or changes a binding. A read-only grant cannot save a draft, a member's grant sees no CMS tools, and a revoked connection stops working. |
| CMS-09 | Referenced media cannot be deleted. The recovery procedure covers SQL and R2 bytes. |
| CMS-10 | An MCP client drafts a migration that renames a field and converts text prices to integers, with values for the prices the converter cannot read. The dry run lists every failure. An administrator activates it in the browser, and published pages show the converted values. A stale or failing migration changes nothing, and no tool activates a migration. |

## 7. The site owner's experience

Draft, 2027-01-02. Language: Indonesian. Out of scope: a free-form page builder, raw HTML or CSS, third-party plugins and themes, and comments.

### 7.1 Corrections to the built product

Found in the review of 2027-01-02, on the dev server and by measuring `rowsRead`.

- **Quota.** With 1,000 published articles, one visit to `/` reads 3,016 rows, one image up to 2,010, and a 20-item page of the media library 63,180. Lists use an index on the publication date. An indexed reference table, written with each entry revision change, answers which drafts and published revisions use an image or an entry. Targets with 1,000 articles, uncached (proposed): `/` at most 200 rows, one image at most 10, a library page at most 200.
- **Caching.** Anonymous public pages are cached for at most 60 seconds, in the browser and in Worker memory, and cleared in the same isolate by a write. Previews stay `no-store`. An image answers `304` to a matching `If-None-Match`.
- **Publication date.** The first publish sets it. Publishing again, or after an unpublish, keeps it, so fixing a typo does not move an old article to the top. Lists sort by it, and templates can bind `entry.published_at` and `item.published_at`. Databases from before this rule start from their current `published_at`. The admin API and MCP report this date as `publishedAt`, also while the entry is unpublished; templates get its day in WIB (`YYYY-MM-DD`, like a date field), until the time zone setting of §7.3.
- **Page title.** `<title>` is "entry title · site name"; the home page shows the site name. This needs a title slot in the starter's `src/renderer.tsx`.
- **Shadowed pages.** A route is refused when its first segment is the slug of a root entry, draft or published, of a type bound to `/*path`. Adding a `/*path` route makes the same check against existing routes. Message: "Alamat ini sudah dipakai halaman “{judul}”. Pilih alamat lain."
- **Root `/:slug`.** It answers before `/*path` for every one-segment path, so any page could share an address with it. It is refused while a type is bound to `/*path`, and adding `/*path` is refused while `/:slug` exists, also when no address collides today. A prefixed pattern such as `/produk/:slug` stays allowed. Message: "Route /:slug di akar situs bentrok dengan alamat halaman. Pakai awalan, misalnya /produk/:slug." Routes made before these two rules keep answering.

### 7.2 Writing and publishing

- **Visual editor** for Markdown fields: headings, bold, italic, lists, quotes, links, tables, and images from the media library. Ruang still stores Markdown, so MCP, migrations, and old entries keep working. An image is stored as a reference to its media ID with alt text; outside image URLs stay refused. Such images count as uses: they cannot be deleted while used and are public only through a published, public field. Markdown the editor cannot represent opens as plain text instead of being changed.
- **One button, "Terbitkan",** saves and publishes in one write. If either check fails, neither happens. "Simpan draf" stays. After publishing, the editor links to the live page ("Lihat di situs").
- **"Pratinjau"** saves the draft and opens the page in a new tab as visitors would see it, for admins only. A type without a route explains: "Jenis konten ini belum punya halaman di situs."
- **Edit conflicts.** When somebody else saved first, the owner chooses "Simpan versi saya", "Pakai versi mereka", or "Kembali mengedit". Both versions stay in the history. The server still detects every conflict: saving over it is a second request that names the version the owner has seen, so a third edit is caught again.
- **"Kembalikan"** in the history shows date and time. Revision numbers show only in advanced mode.
- An error clears when its field is edited. Deletion uses a dialog that names what is removed.

**Words in the simple screens:**

| Concept | Owner sees |
|---|---|
| slug | Alamat halaman |
| content type | Jenis konten |
| entry | its type's label (Artikel, Produk) |
| route binding | Alamat di situs |
| schema version, revision number, migration | not shown |

**Simple and advanced mode.** "Tipe konten" (JSON), "Template", and "Migrasi skema" are hidden unless an admin turns on "Mode lanjutan" in the settings. It is off by default, also after an upgrade. It hides screens and is not a permission: the API checks do not change. Every content type appears in the sidebar under "Konten".

### 7.3 The site without code

Changes to the menus, the home page, and the appearance take effect on "Simpan", never while editing.

- **Menus:** header and footer. An item points to an entry, a list page, or a URL (same URL rule as templates), with one level of sub-items. An item whose entry is not published is left out of the public site. Deleting an entry removes its menu items.
- **Home page:** a list page or one published page of the owner's choice. Unpublishing or deleting that page is refused: "Halaman ini dipakai sebagai beranda. Pilih beranda lain dulu."
- **Appearance:** the logo from the starter's "Logo & aplikasi", plus an accent color, a font from a fixed list, footer text, contact details, and social links. Text on the accent color always keeps readable contrast. The public "Kelola konten" link goes away.
- **Time zone:** a setting with WIB (default), WITA, and WIT. It decides the day a publication date shows on the public site.
- **SEO:** each entry has an optional description and share image; empty ones fall back to the entry's first public text and image. Pages have a canonical URL and share tags. `/sitemap.xml`, `/robots.txt`, and `/feed.xml` (articles) list published content only. An entry can be kept out of search engines. In the editor these settings sit in a "Di mesin pencari" card, closed by default.
- **Lists:** pages of a list use `?halaman=2`, and an out-of-range page answers 404. A relation can have an archive page: a category's page lists its published articles. The built-in categories get `/kategori/:slug`.
- **Changed address:** when a published address changes, the old one redirects (301) to the new one until another entry uses it.

### 7.4 Blocks

A page is a list of blocks with a finished design. The owner adds, fills, orders, duplicates, hides, and deletes blocks; layout, spacing, and colors come from the theme, so a page cannot be broken. Only the "Teks" block has formatted text; the other blocks take plain text.

- First blocks (proposed): hero, text, image with text, gallery, feature list, testimonials, FAQ, pricing, latest entries of a type, call to action, WhatsApp button, map link, and contact details.
- Ordering works by drag and by "Naik"/"Turun" buttons, for keyboard and phone.
- Underneath, the definition format gains `group` (named sub-fields), `repeater` (ordered rows of sub-fields), `gallery` (ordered images), and `blocks` (rows that each name a block), plus multiple relations, URL, email, and file fields. Nesting is at most 3 levels and 100 rows per list; the 256 KB revision limit stays.
- Validation, `public`, reference tracking, schema migrations, templates, and MCP treat nested values by the same rules as top-level ones. Errors name the row: "Testimoni 2: Nama wajib diisi."
- Developers add blocks in code. Owners cannot upload one.
- `halaman` uses blocks. An existing page keeps its text as one text block, through an explicit upgrade that changes no address.

#### Details of Phase 10

Drawn in [prototypes](prototypes/index.html) in step 10.1 and decided by the user on 2027-01-02, after their review (decision 23).

1. **Depth and rows.** At most 3 containers deep (`blocks`, `repeater`, `group`); `blocks` only as a top-level field, never inside another. 100 rows per list, also for blocks, gallery pictures, and multiple relations; 20 fields inside a group or a repeater. A repeater may name one row (`singular`, as in “Tambah varian”). A group left empty as a whole asks nothing, even when a field inside it is required, unless the group itself is required; a row that was added must have its required fields. The 256 KB revision limit stays. The type form offers a group or a repeater only at top level, with short text, long text, number, yes/no, date, choice, picture, link, and email inside; each has its own “required” and “shown on the site”, and no “show only when”. Deeper nesting, Markdown, and relations inside a row come only through JSON.
2. **Blocks on Halaman only.** `blocks` is an ordinary kind in the format, but the type form does not offer it: owner types get group, repeater, and gallery. Artikel keeps its text editor.
3. **File fields come after Phase 10.** No block needs them, and the media library holds pictures only. When built: PDF only, at most 5 MB, the type read from the bytes, served as a download (`Content-Disposition: attachment`, `nosniff`), public only through a published public field, never shown as a page.
4. **WhatsApp and location load nothing from outside.** WhatsApp is a plain `wa.me` link. Location shows the address, an optional photo, and a “Petunjuk arah” link made from the address, or the `https` link the owner pasted. No embedded map, no API key, no script.
5. **A hidden block never reaches a visitor.** The server leaves it out of the page, the preview, the public content API, the description fallback, and the feed, and its pictures are not public through it. The pictures still count as used, its fields are not checked, and the admin and MCP see it. This is the rule of “show only when” (§1).
6. **Block code is not removed.** A released block is retired instead: not offered any more, still drawn, checked, and tracked. A block only gains optional fields; renaming or removing one takes a migration. A block the code does not know (data from a newer version, or a project’s own block that was dropped) is skipped on the site, shows in the editor as “Blok tidak dikenal” that can only be moved or deleted, is saved back unchanged, and keeps its pictures from being deleted. The API refuses a new or changed unknown block.
7. **Delete, then “Urungkan”.** Deleting a block or a row asks nothing; what held something is offered back in its place until the page is saved. This replaces the confirmation dialog of the Phase 7 prototype for blocks.
8. **Upgrading Halaman.** One button for all pages. One write, through the migration machinery, turns the draft and the published text of each page into one Teks block. Titles, addresses, and parents stay, and the site looks the same. Restoring a revision from before turns its text into a Teks block, instead of leaving it out. It is refused, naming the page, while a template of Halaman that was changed in advanced mode shows the text. The migration limits apply (1,000 pages, 8 million characters). A site without any page starts with blocks. Fields the owner added to Halaman stay. The Teks block takes 100,000 characters, the most a Markdown field can.
9. **An empty page offers three arrangements** (about the business; services and prices; contact and location). They add empty blocks, so no made-up text can be published; a draft preview marks the blocks not filled in.
10. **Block content.** “Isi terbaru” takes a type with pages, shows 3, 6, or 12 of its newest published entries, and has no paging. Buttons follow the URL rule of §3. Contact takes address, email, number, and social links from Tampilan. The Galeri block holds photo and caption rows (the caption is the alternative text); the `gallery` field of a type holds pictures only.
11. **Changes of kind.** Short text to link or email (checked), one picture to a gallery, one relation to several. Nothing leaves a group, repeater, or gallery while values exist. A field inside rows changes by the same rules, per row, and the summary names the entry and the row. A line of the summary lists at most 2,000 values and says how many more there are; the list is cut there.
12. **Shrink pictures in the browser before upload** (longest side 1600 px). Without it a 30-picture gallery of phone photos is tens of megabytes for one visitor; resizing on the server stays in the “Later” list of PLAN.
13. **At most 100 values to answer in one save** (user’s orchestrator, 2027-01-02). Above that the save is refused, by the server, before any input is drawn: the message gives the number of values and of entries and the fields, and says what to do (fix the values first, or add a new field and keep the old one; for empty values of a newly required field, save without “Wajib diisi”, fill them, then require it). The count does not depend on answers already sent.
14. **Standard pages draw the new kinds apart from each other** (as the prototype, 2027-01-02). Each row is a bordered card, side by side as far as there is room and one column on a phone; a group has a frame; a link field is a button in the accent color, with black or white text for contrast; pictures and galleries in a row are sized for a card. Only the kinds new in Phase 10 use this: a page or template made before draws the same.

**Estimated cost** (Free Plan: 5M rows read and 100k written a day, 100k requests a day; measured in local workerd where a number is given, 2027-01-02):

- A page with a 30-picture gallery and a block of the 6 newest articles, uncached: about 35 rows for the page (19 for a page today, plus 14 for the block with 1,000 articles; 8 for 3 entries, 26 for 12). The gallery adds none to the page itself.
- Its pictures: one request and 2 rows each, so up to 36 requests and 70 rows for a first visit that scrolls to the end. Requests are the tighter limit: about 2,700 such visits a day. Pictures load as they come into view, and browsers keep them 5 minutes.
- Publishing it writes about 200 rows, most of them for the 30 picture references.
- Stored size: 3 KB for the 13-block sample, 17 KB for a long page (1,500 words, 30 pictures, 20 questions), 36 KB for 100 testimonials. The 256 KB limit is far off. Every save keeps a full revision: 100 saves of the long page are 1.7 MB, also in the backup.
- Admin bundle (gzip, an estimate): today 59.6 KB, and the six screens of Phases 8 and 9 added 19 KB. Rows and the new kinds about 6 KB; the block editor about 10 KB, loaded only on a page editor, as the text editor (197 KB) already is.

### 7.5 Starter sites

- On an empty site, the first admin screen offers "Pilih jenis situs": company profile, katalog produk, or "Mulai kosong". Later: sekolah, masjid, and blog (proposed).
- A starter site installs content types, templates, routes, menu, appearance, and sample content in one write. It only adds: if an ID or address is taken, it installs nothing and says what clashes.
- Sample content is marked. "Hapus isi contoh" removes only samples nobody edited.
- A checklist on the dashboard leads to the first real site: name and logo, contact, home page, first content.

### 7.6 Making a content type without JSON

“Jenis konten”, under “Konten”, is where an admin makes and changes types. It needs no JSON and uses no technical word. The JSON screen stays in advanced mode as “Impor & ekspor jenis”, and the definition it exports is the one the form edits.

**The form.** Name, what one entry is called, whether the type has pages on the site and at which address, whether a page can sit under another, and its fields: name, kind, required, shown on the site, help text, “show only when” (§1), and rupiah for a whole number. The kinds are those of §1; `group`, `repeater`, and `gallery` join in Phase 10.

- The type ID comes from its name, and a field name from the field’s label. Both stay when the label changes, so renaming moves no data. Ruang avoids reserved and used names. Two types, or two fields of a type, cannot have the same label.
- A new field is shown on the site by default when the type has pages, with a switch per field.
- **Built-in types** (Artikel, Halaman, Kategori) take new fields, and new labels, help texts, and order. Their name, address, and nesting, and every shipped field’s kind, requirement, visibility, and limits, stay. They cannot be deleted. The advanced screens behave as before.

**Saving.** First the effect in plain words: what is added or renamed, what stops showing, what disappears (counted and named by entry title, for the draft and for the published version), which values convert to what, which values need an answer, and which pages change. Then one write holds the definition, the entry revisions, the templates, the routes, the menus, and the redirects. A failure leaves everything as it was.

- It uses the dry run, token, and activation of §1. Ruang writes the migration itself and asks only for the values it cannot convert, or lets the owner leave them empty.
- The server refuses when anything the summary was made from has changed since. Somebody else’s change to the same type is never saved over: the owner loads the latest version and makes the change again (entries differ: decision 13).
- One save rewrites at most what one migration may (§1: 1,000 entries, 8 million characters). A type with more says so on its screen before the owner starts; a change that rewrites few entries, or none, still saves.
- A change of kind that no converter can read (to a picture, say) is taken only while no entry holds a value in the field.

**Standard pages.** A type with pages gets a list at `/<alamat>` and a page per published entry at `/<alamat>/:slug` (`/<alamat>/*path` when nested), showing the fields marked for the site in form order.

- Ruang remembers the templates it wrote. Saving the type remakes them while their draft and published layouts are still those. A template changed in advanced mode is the admin’s and is never remade: the summary says a new field will not appear on it, and removing or converting a field it shows is refused, naming the page.
- The shipped templates of the built-in types count as Ruang’s while unchanged. Their standard layout is the shipped one with blocks added for new fields. An upgrade changes no type, template, route, or page by itself.
- “← Semua catatan” on the shipped article page goes to the article list (`list.url`), not to `/`. An unchanged shipped page does so without a new template revision.
- After making a type with pages, the owner can add its list to the top menu.
- **Changed address.** Only for a type that is not built in. The old list address and every published entry address redirect (301) to the new ones, through later slug changes and further moves, without chains. One row per move stands for the whole type: a page under an old address is looked for among the type’s pages of now, so an old address with the slug of a newer entry leads to that entry. Routes that advanced mode arranged otherwise are shown but not edited in the form.
- **Pages turned off.** The routes and Ruang’s templates go, with the menu items that point at the list; entries stay, and changed templates stay unused. Refused while the home page is the list or a page of this type.

**Deleting.** A type goes with its pages (routes and templates, changed ones without a route too), its migrations, and its definition history, in one write; the confirmation names them. It is refused, naming each reason, for a built-in type, while it has entries, a menu points at its list, the home page shows it, another type takes a relation from it, another type’s page lists its entries, or a changed template of it still has a route. Media files stay. In advanced mode, a template with no route that the home page does not use, and a migration draft that was never activated, can be deleted.

### Decisions

1. **The audience is the non-technical site owner** (user, 2027-01-02). Changed on 2027-01-02 from an administrator who imports JSON files.
2. **Blocks instead of a free-form builder** (user, 2027-01-02): owners arrange finished designs.
3. **The order after the site without code: content types without JSON, then blocks, then starter sites** (user, 2027-01-02; PLAN Phases 9 to 11). The type editor's standard pages use the lists, and a new type needs the menus, that come first. Changed on 2027-01-02 from blocks and starter sites before the field builder.
4. **JSON, templates, and migrations move to an advanced mode, off by default** (user, 2027-01-02).
5. **Markdown stays the stored text format** (user, 2027-01-02, with the plan). The Tiptap editors in `alurkerja`, `jagawp`, and `ruangtim` store JSON, so only their interface can be reused.
6. **The first starter sites are company profile and katalog produk** (user, 2027-01-02). The others follow later.
7. **An editor role and a contact form wait** (user, 2027-01-02). Until then, a company profile uses the WhatsApp button and contact details.
8. **Visitors may see a change up to 60 seconds late** (user, 2027-01-02), to save Free Plan quota.
9. **The publication day is in WIB** (user, 2027-01-02). A time zone setting (WIB, WITA, WIT) comes in Phase 8.
10. **Menus, home page, and appearance take effect on "Simpan"** (user, 2027-01-02, after the prototypes).
11. **"Pratinjau" opens a new tab** (user, 2027-01-02), so the editor stays open.
12. **The "Di mesin pencari" card is closed by default** (user, 2027-01-02), because its values fill themselves.
13. **An edit conflict may be saved over** (user, 2027-01-02), by a second request that names the version seen.
14. **Only the "Teks" block formats text** (user, 2027-01-02).
15. **Standard pages follow the fields** while their template was not changed in advanced mode (user, 2027-01-02, after the type prototypes).
16. **Built-in types take new fields and new labels only** (user, 2027-01-02): no deletion and no change of kind.
17. **A type’s standard pages go with it** (user, 2027-01-02). It is refused while it has entries or a menu, the home page, or another type uses it.
18. **A new field shows on the site by default** when the type has pages, with a switch per field (user, 2027-01-02).
19. **A type change is never saved over another** (user, 2027-01-02), unlike entries (decision 13).
20. **A whole number can show as rupiah** on the site and in the admin; the stored value stays an integer (user, 2027-01-02).
21. **The sidebar reads** Konten, Tampilan situs, Kelola (Pengaturan first), Mode lanjutan (user, 2027-01-02, as in the prototype).
22. **A type’s page address changes only with redirects** for its list and entries, and a value hidden by “show only when” never reaches public data (user, 2027-01-02).
23. **The details of Phase 10** in §7.4, items 1 to 12 (user, 2027-01-02, after the prototypes).
24. **Two releases:** 0.7.0 the nested kinds, 0.8.0 the blocks (user, 2027-01-02).
25. **A block or row is deleted without a question,** with “Urungkan” until the page is saved (user, 2027-01-02).
26. **File fields come after Phase 10** (user, 2027-01-02).

### Open questions

None. What is still marked "proposed" (the block list, starter sites) is settled when its phase starts.

### Acceptance for §7

| ID | Observable result |
|---|---|
| CMS-11 | With 1,000 articles, `/`, one image, and one library page stay within the row targets of §7.1. |
| CMS-12 | Publishing an old article again keeps its date and its place in the list. |
| CMS-13 | The server-rendered HTML of each public page has its own `<title>`. |
| CMS-14 | A route that would cover an existing page is refused, and the page keeps answering. |
| CMS-15 | Text with an image made in the visual editor is stored as Markdown and shown publicly. The image cannot be deleted while used. An old entry opened and saved without edits keeps its text. |
| CMS-16 | "Terbitkan" publishes unsaved edits in one step; with an invalid field, nothing is saved or published. |
| CMS-17 | In simple mode no screen shows JSON, a schema version, or a migration. (Browser check.) |
| CMS-18 | An owner sets menu, home page, color, and contact details, and the public site follows without a deploy. Drafts never appear in a menu, sitemap, or feed. |
| CMS-19 | A list with more entries than one page can be browsed to its last entry, and a category page lists only its published articles. |
| CMS-20 | The old address of a renamed published page redirects to the new one. |
| CMS-21 | An owner builds a page from five kinds of blocks and reorders them by button at 360 px. Nested errors name the row. |
| CMS-22 | Private nested fields and images used only in drafts never reach the public site, and a migration keeps nested values. |
| CMS-23 | A starter site installs completely on an empty site, and installs nothing when an address is taken. Edited samples survive "Hapus isi contoh". |
| CMS-24 | An admin makes a type with pages, then renames and converts a field, without JSON. Entries keep their values. |
| CMS-25 | A person who is not technical goes from a new installation to a published company profile without help. (Observed with a real person.) |
| CMS-26 | A value hidden by “show only when” appears in no public page, list, API answer, feed, sitemap, share tag, or visitor preview, and its image is not public through it. |
| CMS-27 | Changing a type’s address redirects its list and every published entry. |
| CMS-28 | A type in use is not deleted, and the message names why; an unused one goes with its pages in one write. |
| CMS-29 | Upgrading from 0.5.0 changes no type, template, route, or page by itself, and every 0.5.0 definition and template still works. |

## References

- Payload 3.94.2: [admin field renderer](https://github.com/payloadcms/payload/blob/v3.94.2/packages/ui/src/forms/RenderFields/index.tsx), [JSON Schema output for type generation](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/bin/generateTypes.ts), and [website block renderer](https://github.com/payloadcms/payload/blob/v3.94.2/templates/website/src/blocks/RenderBlocks.tsx).
- WebSiap CMS: `packages/core/src/collections/compile-definition.ts` and `packages/worker/src/do/collections/{definitions,records}.ts` in the `websiap-cms` repository.
- Starter extension rules: [plugin specification](../plugins/SPEC.md).
- Starter MCP server and tool contract: [MCP specification](../mcp/SPEC.md), `src/server/tool.ts`, and the example `src/features/notes/tools.ts`.
