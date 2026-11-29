# Ruang CMS implementation plan

Behavior contract: [SPEC.md](SPEC.md). Resume work from [HANDOFF.md](HANDOFF.md). Each phase ends with a working feature. Keep the old CMS live until Phase 3.

## Phase 1: Generate the admin from a JSON definition

- [ ] **1.1 Define and activate content types.** Add the file contract under `src/features/cms/`. Add append-only migrations for definitions and schema revisions. Implement admin import, dry run, activation with the expected schema version, and export. Validate `hierarchical` and relation `onDelete`. Reject changes that need an explicit migration. Add route files under `routes/api/admin/`.
- [ ] **1.2 Store entries and publish revisions.** Add fixed SQLite tables for entry identity and revisions. Implement draft save, publish, unpublish, restore, delete, and conflict reporting. Enforce slug scope and reserved segments, parent and cycle checks, and relation `onDelete` rules in the same write. Put compatibility checks and writes in the Durable Object. Keep public lookups separate from draft lookups.
- [ ] **1.3 Build generic admin routes.** Add a content-type list, paginated entry list, and a generated form. Reuse the starter's form and table components. Add the base controls, slug and parent controls, a relation picker, and an image picker backed by an admin media library. Add the R2 binding to `wrangler.jsonc` and its type to `src/project/env.d.ts`, and check that `bun run deploy` creates the bucket. Serve public media only when a published revision references it.
- [ ] **1.4 Exercise the product example.** Import `produk` through the admin. Create an entry with a photo, publish it, and save a later draft. Make sure that unauthorized users cannot open the admin or preview. Show field errors, a slug conflict, and a stale-revision conflict without losing editor input. Write and exercise the SQL and R2 recovery procedure.

**Exit:** CMS-01 through CMS-04 and CMS-09 pass for the generic model. Article, category, and page routes still use the old model.

## Phase 2: Render published templates in Hono

- [ ] **2.1 Define the template contract and renderer.** Implement the node catalog, typed bindings, bounded repeat and presence rules, and safe URL rules. Make sure that each binding matches a field and that the renderer only receives approved public data.
- [ ] **2.2 Add versioned templates and route bindings.** Store template drafts and published revisions in SQLite. Add an admin import, preview, publish, and restore flow. Keep preview behind admin authorization. Place explicit list and detail route bindings in the CMS plugin. Reject route conflicts before activation.
- [ ] **2.3 Exercise a catalog and detail page.** Publish a product list and a detail view. Change the layout without changing the schema or entry. Preview the draft, publish it, then restore the previous template. Add coverage for stale data, missing optional fields, invalid bindings, and private data.

**Exit:** CMS-05 and CMS-06 pass. Public requests never read draft templates or entries. The product list uses a bounded server query, not per-node database reads.

## Phase 3: Migrate existing Ruang content

- [ ] **3.1 Map the old model.** Define the article, category, and page types. Map stable IDs, categories, slugs, timestamps, body formats, and visibility. Preserve the page tree and the rule that a draft ancestor hides its descendants.
- [ ] **3.2 Test migration and recovery on a copy.** Compare counts, category references, generated paths, breadcrumbs, and draft visibility. Include slugs that collide once the data shares the generic model's uniqueness scope, missing parents, old text with Markdown syntax, and an unpublish case. A failed migration must leave the old data usable.
- [ ] **3.3 Switch writers and readers.** Take a recovery snapshot before cutover. Prevent concurrent edits during the copy and switch. Replace old writers only after the generic admin can edit the migrated data. Remove obsolete routes and code after the switch. Keep applied migration names unchanged. Defer deletion of legacy tables until recovery no longer depends on them.

**Exit:** CMS-07 passes on an upgrade fixture and a fresh installation. There is one writer for each content record.

## Phase 4: Add MCP tools for drafts

- [ ] **4.1 Add read tools.** Create `src/features/cms/tools.ts`, following `src/features/notes/tools.ts`. Add `read` tools with `access: 'admin'` for content types, entries, templates, and route bindings, plus the content type dry run. Build the input and output schemas from the CMS `contract.ts` limits. Do not add a CMS credential or token table, and do not copy the shared WebSiap CMS transfer secret model.
- [ ] **4.2 Add draft tools.** Add `write` tools that save an entry draft and a template draft. They call the same RPC methods and parsers as the admin routes and require `expectedRevision`. Do not declare tools for publishing, unpublishing, restoring, deleting, schema activation, bindings, media, accounts, or settings.
- [ ] **4.3 Exercise the permission boundary.** Write tool tests next to the plugin (`callTool` with a real session). Check that a draft saved through MCP leaves the live site unchanged, that a read-only grant cannot save, that a member sees no CMS tools, that a stale `expectedRevision` returns a conflict, and that a revoked connection fails. Try the flow once with the local MCP Inspector.

**Exit:** CMS-08 passes. Publishing and schema activation still happen only in the browser admin. Entry tools need Phase 1, and template tools need Phase 2.

## Phase 5: Migrate schemas with existing data

- [ ] **5.1 Define the migration contract.** Add append-only tables for migration drafts. Implement the operations, the converter list, per-entry values, and the limit on entries per migration. Implement the dry run with values before and after.
- [ ] **5.2 Activate migrations.** Activate with the migration draft revision and the expected schema version. Repeat the dry run inside the write. Write the schema revision, entry revisions, and template revisions in one write. Rewrite template bindings for renames.
- [ ] **5.3 Add the review screen and MCP tools.** Show the dry run in the admin: affected entries, values before and after, failures, and templates. Add the migration draft save (`mcp:write`), read, and dry run (`mcp:read`) tools. Do not add an activation tool.
- [ ] **5.4 Exercise the product example.** Rename a field and convert text prices to integers on `produk`. Supply values for the prices the converter cannot read. Activate, check the public pages, then undo with a reverse migration. Cover a stale activation, an entry saved after the dry run, and a migration over the entry limit.

**Exit:** CMS-10 passes. Activation still happens only in the browser admin.

## Verification per phase

Run `bun run check` and the focused Workerd test file for the behavior that changed. Cover the public URL and the admin authorization boundary in Worker tests. Open the changed admin and public views in the browser. Before the first release with migrated content, run the branch release checks and exercise recovery on a copy.

## Decisions before implementation

- In Step 1.1, set the limits the specification leaves open: file size, `maxLength`, select options, and revision size. The field catalog, name rules, reserved names, and the 50-field limit are already in the specification.
- In Step 1.3, settle the media limits. In Step 1.4, settle the recovery procedure. Do not add R2 to the content type or template storage paths.
- In Step 2.1, settle the initial layout values and binding grammar. Use the product example to decide what the renderer needs. Choose the Markdown library (none is installed) and check that it renders without raw HTML.
- In Step 5.1, settle the converter list and the entry limit per migration. Measure one activation at that limit.
- In Step 3.2, write down the recovery steps for the actual deployment before any data change.
