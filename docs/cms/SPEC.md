# Ruang CMS: schema-driven content and templates

Status: approved direction. This document defines the target behavior, not the current product.

## Goal

An administrator defines a content type in a JSON file. Ruang adds a list and editor for that type without a code change or deploy. An administrator, or an AI client acting for one through MCP, can also draft a public template without a deploy. The administrator previews it before publication.

Ruang keeps Hono SSR, React admin, and SQLite in the starter's Durable Object. All CMS behavior belongs in `src/features/cms/` or project extension files. R2 stores media bytes only. Ruang does not install Payload, run a visual builder, or execute code from content or templates.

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

Top-level keys are `formatVersion` (must be `1`), `id`, `label`, `titleField`, `hierarchical` (optional boolean), and `fields`. Any other key is rejected.

- `id` matches `^[a-z][a-z0-9-]{0,39}$`. A field `name` matches `^[a-z][a-z0-9_]{0,39}$`.
- `label` is a non-empty string, for the type and for each field.
- `fields` holds 1 to 50 fields.
- These field names are reserved: `id`, `slug`, `parent`, `status`, `revision`, `created_at`, `updated_at`, `published_at`.

Every field accepts `name`, `type`, `label`, `required`, and `public`. Each type adds only these properties:

| Type | Extra properties | Rules |
|---|---|---|
| `text` | `maxLength`, `default` | |
| `textarea` | `maxLength`, `default` | |
| `markdown` | `maxLength` | Rendered without raw HTML. |
| `integer` | `min`, `max`, `default` | `min` ≤ `max`. `default` is an integer within the bounds. |
| `boolean` | `default` | `default` is `true` or `false`. |
| `date` | `default` | |
| `select` | `options`, `default` | `options` is a non-empty list. `default` is one of the options. |
| `image` | none | Refers to a media record. |
| `relation` | `target`, `onDelete` | `target` names an existing type. `onDelete` is `restrict` or `clear`. A required relation cannot use `clear`. |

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
- One migration changes at most 200 entries and holds at most 50 operations, in a document of at most 512 KB. Activating 200 entries took about 10 ms in local workerd (`migrations.test.ts`).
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

- Nodes: `section` (width), `stack` (gap), `grid` (columns 1 to 4, gap), `heading` (level 1 to 3), `text` (tone, size, format `date`, `number`, or `rupiah`), `image` (ratio, rounded), `link`, `markdown`, `list` (limit, columns, gap, order `newest`, `oldest`, or `title`), `badge`, `button` (a fixed `href`), and `breadcrumb`. Each node lists its props with named or bounded values. An unknown node, prop, or key is an error.
- Bindings: a detail template binds `entry.<public field>` and `entry.url`. A hierarchical type adds the lists `entry.ancestors` and `entry.children` (`title`, `url`). A list template binds `items`; inside a `list`, `item.<public field>` and `item.url`. A binding names a path, never an expression. Its kind must fit the node: an `image` binds an image field, and a `markdown` node binds a Markdown field. `when` names a path, and the node renders only when that value is present.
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

Bindings live in the database, so the CMS plugin's public fallback (`routes/public/[...path].tsx`) serves them. File routes of every plugin answer first, so a binding can never shadow them. Activation rejects a pattern that a file route already serves, because the binding would never answer. It also rejects a pattern that overlaps another binding. The fallback resolves bindings in a fixed order: exact paths, then `:slug` patterns, then `*path` patterns. A request that no binding matches goes on to the 404 page.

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

## References

- Payload 3.94.2: [admin field renderer](https://github.com/payloadcms/payload/blob/v3.94.2/packages/ui/src/forms/RenderFields/index.tsx), [JSON Schema output for type generation](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/bin/generateTypes.ts), and [website block renderer](https://github.com/payloadcms/payload/blob/v3.94.2/templates/website/src/blocks/RenderBlocks.tsx).
- WebSiap CMS: `packages/core/src/collections/compile-definition.ts` and `packages/worker/src/do/collections/{definitions,records}.ts` in the `websiap-cms` repository.
- Starter extension rules: [plugin specification](../plugins/SPEC.md).
- Starter MCP server and tool contract: [MCP specification](../mcp/SPEC.md), `src/server/tool.ts`, and the example `src/features/notes/tools.ts`.
