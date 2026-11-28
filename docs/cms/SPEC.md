# Ruang CMS: schema-driven content and templates

Status: approved direction. This document defines the target behavior, not the current product.

## Goal

An administrator defines a content type in a JSON file. Ruang adds a list and editor for that type without a code change or deploy. An administrator or AI agent can also draft a public template without a deploy. The administrator previews it before publication.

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
- Entry identity, slug, revisions, timestamps, and publication state belong to Ruang. They do not appear as custom field names.

### Import and activation

Administrators import and export JSON files. The database stores the active definition and its version history. A file in a repository is not a second live source. Ruang does not import files automatically at startup.

Import starts with a dry run, which reports changes and conflicts without writing. Activation checks the expected schema version and repeats the compatibility checks before it writes. A stale dry run cannot authorize a change against a newer schema.

The server checks active drafts and published entries, plus bindings in published templates. A compatible change can activate without a migration. Adding an optional field or changing a label are examples. A rename, deletion, or type change that affects existing data requires an explicit migration. A new rule cannot invalidate a published entry at activation. Ruang does not silently remove unknown or incompatible values. Old revisions retain the schema version that describes their data.

## 2. Admin, storage, and publication

A generic admin route lists content types and opens their entry lists and editors. The editor reads the active definition and chooses existing React controls by field type. It displays Indonesian labels and errors. The admin shows field errors at the affected inputs and retains edits after rejection.

The Durable Object owns the write rules. The server makes sure that every write matches the active schema, regardless of the caller. Authentication and authorization remain separate from field validation. All CMS writes use plugin `write(...)` RPC wrappers and the backup lock.

SQLite uses fixed tables for content types, schema revisions, entries, and entry revisions. Entry revisions store custom data as JSON. The database keeps identity and routing fields outside that JSON. Ruang does not create tables or columns for individual content types.

- An entry has a working draft and can have a separate published revision. Saving a draft does not change public data or its URL.
- A save or publish supplies `expectedRevision`. A stale write returns a conflict without changing the entry. Publish also applies the active schema and checks references before it changes the published revision.
- Unpublish removes the public revision from live reads. It preserves the draft and history. Restoring a past revision creates a new draft and does not publish it.
- Only authorized administrators can preview drafts. Public routes cannot opt in to draft reads with a query parameter. Preview responses use `no-store`.
- Media metadata and references stay in SQLite. Media bytes stay in R2. The admin cannot delete media that active drafts or published revisions still use. A rollback reports missing dependencies rather than publishing a broken revision.

A SQL backup covers CMS definitions, entries, revisions, templates, and media metadata. It does not include R2 bytes. The media workflow must document how to back up and recover the bucket separately.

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

An administrator imports or edits a template draft, previews it with sample data or an entry, and publishes it explicitly. Template revisions are independent from entry revisions. Restoring a template does not change entry content. An AI agent can read definitions and write drafts with a scoped credential. It cannot activate schemas, publish, delete entries, or manage accounts.

## 4. Routes and cutover

The CMS plugin owns route bindings between published templates and public paths. A binding is the explicit assignment of a path pattern to a view. Templates do not register routes by themselves. The first route patterns are a collection list and a detail route with `:slug`. Bindings must not shadow starter or existing CMS routes. Public lookups use only published entries and templates.

The current article, category, and page features stay active during development. Cutover moves all existing data to the generic model before it removes the old read and write paths. It preserves:

| Existing behavior | Cutover requirement |
|---|---|
| `/` and `/posts/:slug` | Keep both URLs and current published visibility. |
| Page paths and breadcrumbs | Keep the slug chain and publication rules for ancestors. |
| Draft posts and pages | Keep drafts off the public site. |
| Plain-text bodies | Preserve their display. Do not interpret them as Markdown without an explicit conversion. |
| Category references | Keep the relation. Deleting a category leaves its posts uncategorized. |
| Admin access | Keep editing and preview behind the starter's admin authorization. |

The cutover must not maintain two writers for the same content. Keep a tested recovery path before switching public reads or removing legacy code.

## 5. Acceptance

| ID | Observable result |
|---|---|
| CMS-01 | An admin imports a new type and edits its entries in a generated form without a deploy. |
| CMS-02 | The API rejects invalid data and stale edits. The saved entry does not change. |
| CMS-03 | A draft edit stays private. Publish replaces the live revision. Restore creates a draft. |
| CMS-04 | An incompatible schema or stale activation fails without changing live data. |
| CMS-05 | A template change restyles a list and a detail view without a deploy or content edit. |
| CMS-06 | Anonymous preview, private bindings, raw code, unknown nodes, and invalid URLs cannot reach the public renderer. |
| CMS-07 | Existing URLs, relations, and page visibility work after migration. Old plain text still displays as plain text. |
| CMS-08 | An AI credential can write a draft but cannot publish, delete, activate a schema, or manage accounts. |
| CMS-09 | Referenced media cannot be deleted. The recovery procedure covers SQL and R2 bytes. |

## References

- Payload 3.94.2: [admin field renderer](https://github.com/payloadcms/payload/blob/v3.94.2/packages/ui/src/forms/RenderFields/index.tsx), [JSON Schema output for type generation](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/bin/generateTypes.ts), and [website block renderer](https://github.com/payloadcms/payload/blob/v3.94.2/templates/website/src/blocks/RenderBlocks.tsx).
- WebSiap CMS: `packages/core/src/collections/compile-definition.ts` and `packages/worker/src/do/collections/{definitions,records}.ts` in the `websiap-cms` repository.
- Starter extension rules: [plugin specification](../plugins/SPEC.md).
