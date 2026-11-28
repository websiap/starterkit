# Ruang CMS implementation plan

Behavior contract: [SPEC.md](SPEC.md). Resume work from [HANDOFF.md](HANDOFF.md). Each phase ends with a working feature. Keep the old CMS live until Phase 3.

## Phase 1: Generate the admin from a JSON definition

- [ ] **1.1 Define and activate content types.** Add the file contract under `src/features/cms/`. Add append-only migrations for definitions and schema revisions. Implement admin import, dry run, activation with the expected schema version, and export. Add route files under `routes/api/admin/`.
- [ ] **1.2 Store entries and publish revisions.** Add fixed SQLite tables for entry identity and revisions. Implement draft save, publish, unpublish, restore, and conflict reporting. Put compatibility checks and writes in the Durable Object. Keep public lookups separate from draft lookups.
- [ ] **1.3 Build generic admin routes.** Add a content-type list, paginated entry list, and a generated form. Reuse the starter's form and table components. Add the base controls, a relation picker, and an image picker backed by an admin media library. Document SQL and R2 recovery separately.
- [ ] **1.4 Exercise the product example.** Import `produk` through the admin. Create an entry with a photo, publish it, and save a later draft. Make sure that unauthorized users cannot open the admin or preview. Show field errors and a conflict without losing editor input.

**Exit:** CMS-01 through CMS-04 and CMS-09 pass for the generic model. Article, category, and page routes still use the old model.

## Phase 2: Render published templates in Hono

- [ ] **2.1 Define the template contract and renderer.** Implement the node catalog, typed bindings, bounded repeat and presence rules, and safe URL rules. Make sure that each binding matches a field and that the renderer only receives approved public data.
- [ ] **2.2 Add versioned templates and route bindings.** Store template drafts and published revisions in SQLite. Add an admin import, preview, publish, and restore flow. Keep preview behind admin authorization. Place explicit list and detail route bindings in the CMS plugin. Reject route conflicts before activation.
- [ ] **2.3 Exercise a catalog and detail page.** Publish a product list and a detail view. Change the layout without changing the schema or entry. Preview the draft, publish it, then restore the previous template. Add coverage for stale data, missing optional fields, invalid bindings, and private data.

**Exit:** CMS-05 and CMS-06 pass. Public requests never read draft templates or entries. The product list uses a bounded server query, not per-node database reads.

## Phase 3: Migrate existing Ruang content

- [ ] **3.1 Map the old model.** Define the article, category, and page types. Map stable IDs, categories, slugs, timestamps, body formats, and visibility. Preserve the page tree and the rule that a draft ancestor hides its descendants.
- [ ] **3.2 Test migration and recovery on a copy.** Compare counts, category references, generated paths, breadcrumbs, and draft visibility. Include duplicate sibling slugs, missing parents, old text with Markdown syntax, and an unpublish case. A failed migration must leave the old data usable.
- [ ] **3.3 Switch writers and readers.** Take a recovery snapshot before cutover. Prevent concurrent edits during the copy and switch. Replace old writers only after the generic admin can edit the migrated data. Remove obsolete routes and code after the switch. Keep applied migration names unchanged. Defer deletion of legacy tables until recovery no longer depends on them.

**Exit:** CMS-07 passes on an upgrade fixture and a fresh installation. There is one writer for each content record.

## Phase 4: Add scoped AI draft access

- [ ] **4.1 Review starter support.** Inspect MCP and server API support on the branch after syncing `main`. Use the supported extension point. Do not copy the shared WebSiap CMS transfer secret model into Ruang.
- [ ] **4.2 Add read and draft operations.** Allow the agent to read definitions and write entry or template drafts. Call the same CMS rules as the admin. Keep token rotation and revocation separate from login sessions.
- [ ] **4.3 Exercise the permission boundary.** Make sure that an agent can write a draft but cannot publish, delete, activate a schema, or change an account. Make sure that a revoked token no longer works.

**Exit:** CMS-08 passes. All production publish and schema activation actions still require an administrator.

## Verification per phase

Run `bun run check` and the focused Workerd test file for the behavior that changed. Cover the public URL and the admin authorization boundary in Worker tests. Open the changed admin and public views in the browser. Before the first release with migrated content, run the branch release checks and exercise recovery on a copy.

## Decisions before implementation

- In Step 1.1, set file and field limits. Use the explicit `public` field flag from the specification.
- In Step 1.3, settle the media limits and recovery procedure. Do not add R2 to the content type or template storage paths.
- In Step 2.1, settle the initial layout values and binding grammar. Use the product example to decide what the renderer needs.
- In Step 3.2, write down the recovery steps for the actual deployment before any data change.
