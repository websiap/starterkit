// Ruang CMS: content types defined in JSON, entries, media, and templates on route bindings. Its migrations and its
// Durable Object RPC methods; logic lives in each folder's `server.ts`. Writes run inside the backup write lock.
import { builtinSeedSql } from './builtin'
import { clearPageCache } from './pages/cache'
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { CATEGORY_PAGES_SQL } from './category-pages'
import { STANDARD_PAGES_SQL } from './standard-pages'
import * as contentTypes from './content-types/server'
import * as typeForm from './content-types/form-server'
import * as removal from './content-types/remove'
import type { TypeSave } from './content-types/form'
import * as entries from './entries/server'
import type { EntryInput } from './entries/contract'
import * as media from './media/server'
import * as listing from './site/listing'
import * as site from './site/server'
import * as templates from './templates/server'
import * as migrations from './migrations/server'

// Content type and entry writes touch several rows: run each in one SQLite transaction so a failure leaves nothing.
const atomic = <T>({ storage }: RpcContext, run: (sql: SqlStorage) => T) => storage.transactionSync(() => run(storage.sql))

/** A preview carries the site's menus, as the page it previews will. */
const framed = <T extends object | null>(sql: SqlStorage, input: T) => input && !('error' in input) ? { ...input, site: site.siteFrame(sql) } : input

const plugin = definePlugin({
  name: 'cms',
  after: ['auth'],
  // A new database instance (a restore, a test's fresh database) must not be served with the pages of the last one.
  init: () => clearPageCache(),
  migrations: [
    // Names recorded by databases before plugins existed: never rename them.
    {
      name: 'cms_0001_posts',
      sql: `CREATE TABLE posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160),
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX posts_public ON posts(status, created_at DESC);`,
    },
    {
      name: 'cms_0002_categories',
      sql: `CREATE TABLE categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160)
  );
  ALTER TABLE posts ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
  CREATE INDEX posts_category ON posts(category_id);`,
    },
    {
      name: 'cms_0003_pages',
      sql: `CREATE TABLE pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 160),
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
    parent_id INTEGER REFERENCES pages(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK(parent_id IS NULL OR parent_id <> id)
  );
  CREATE UNIQUE INDEX pages_root_slug ON pages(slug) WHERE parent_id IS NULL;
  CREATE UNIQUE INDEX pages_child_slug ON pages(parent_id,slug) WHERE parent_id IS NOT NULL;`,
    },
    {
      // One row per content type; its definitions are schema revisions, the active one at schema_version.
      name: 'cms_0004_content_types',
      sql: `CREATE TABLE cms_types (
    id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 40),
    schema_version INTEGER NOT NULL CHECK(schema_version >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE cms_schema_revisions (
    type_id TEXT NOT NULL REFERENCES cms_types(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK(version >= 1),
    definition TEXT NOT NULL CHECK(length(definition) <= 65536),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (type_id, version)
  ) WITHOUT ROWID;`,
    },
    {
      // Entry identity and routing (draft and published), and every revision's slug, parent, and custom data as JSON.
      name: 'cms_0005_entries',
      sql: `CREATE TABLE cms_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type_id TEXT NOT NULL REFERENCES cms_types(id),
    revision INTEGER NOT NULL CHECK(revision >= 1),
    slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 160),
    parent_id INTEGER REFERENCES cms_entries(id),
    published_revision INTEGER CHECK(published_revision BETWEEN 1 AND revision),
    published_slug TEXT,
    published_parent_id INTEGER REFERENCES cms_entries(id),
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK((published_revision IS NULL) = (published_slug IS NULL) AND (published_revision IS NULL) = (published_at IS NULL))
  );
  CREATE INDEX cms_entries_type ON cms_entries(type_id, updated_at);
  CREATE INDEX cms_entries_slug ON cms_entries(type_id, slug);
  CREATE INDEX cms_entries_published_slug ON cms_entries(type_id, published_slug) WHERE published_revision IS NOT NULL;
  CREATE INDEX cms_entries_parent ON cms_entries(parent_id) WHERE parent_id IS NOT NULL;
  CREATE INDEX cms_entries_published_parent ON cms_entries(published_parent_id) WHERE published_parent_id IS NOT NULL;
  CREATE TABLE cms_entry_revisions (
    entry_id INTEGER NOT NULL REFERENCES cms_entries(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision >= 1),
    schema_version INTEGER NOT NULL CHECK(schema_version >= 1),
    slug TEXT NOT NULL,
    parent_id INTEGER,
    data TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('save', 'restore', 'clear')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entry_id, revision)
  ) WITHOUT ROWID;`,
    },
    {
      // Media metadata. The bytes live in R2 under object_key; references live in entry revision data.
      name: 'cms_0006_media',
      sql: `CREATE TABLE cms_media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL CHECK(length(file_name) BETWEEN 1 AND 200),
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size > 0),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );`,
    },
    {
      // Templates with their layout revisions, and the route bindings that put published templates on public paths.
      name: 'cms_0007_templates',
      sql: `CREATE TABLE cms_templates (
    id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 60),
    type_id TEXT NOT NULL REFERENCES cms_types(id),
    view TEXT NOT NULL CHECK(view IN ('list', 'detail')),
    revision INTEGER NOT NULL CHECK(revision >= 1),
    published_revision INTEGER CHECK(published_revision BETWEEN 1 AND revision),
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK((published_revision IS NULL) = (published_at IS NULL))
  );
  CREATE TABLE cms_template_revisions (
    template_id TEXT NOT NULL REFERENCES cms_templates(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision >= 1),
    layout TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('save', 'restore', 'migrate')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (template_id, revision)
  ) WITHOUT ROWID;
  CREATE TABLE cms_bindings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pattern TEXT NOT NULL UNIQUE CHECK(length(pattern) BETWEEN 1 AND 200),
    template_id TEXT NOT NULL REFERENCES cms_templates(id),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );`,
    },
    {
      // The built-in article, category, and page types with their published templates and bindings (builtin.ts).
      name: 'cms_0008_builtin_types',
      sql: builtinSeedSql(),
    },
    {
      // The legacy posts, categories, and pages had no production data (SPEC §5). Their migrations stay above.
      name: 'cms_0009_drop_legacy',
      sql: `DROP TABLE posts;
  DROP TABLE pages;
  DROP TABLE categories;`,
    },
    {
      // Migration drafts (SPEC §1 "Schema migrations"): one row per migration, its document revisions append only.
      name: 'cms_0010_migrations',
      sql: `CREATE TABLE cms_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type_id TEXT NOT NULL REFERENCES cms_types(id),
    revision INTEGER NOT NULL CHECK(revision >= 1),
    base_schema_version INTEGER NOT NULL,
    activated_schema_version INTEGER,
    activated_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK((activated_at IS NULL) = (activated_schema_version IS NULL))
  );
  CREATE TABLE cms_migration_revisions (
    migration_id INTEGER NOT NULL REFERENCES cms_migrations(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision >= 1),
    document TEXT NOT NULL CHECK(length(document) <= 524288),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (migration_id, revision)
  ) WITHOUT ROWID;`,
    },
    {
      // Entry revisions written by a migration carry action 'migrate'. SQLite cannot change a CHECK, so the table is rebuilt.
      name: 'cms_0011_entry_revision_migrate',
      sql: `CREATE TABLE cms_entry_revisions_next (
    entry_id INTEGER NOT NULL REFERENCES cms_entries(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision >= 1),
    schema_version INTEGER NOT NULL CHECK(schema_version >= 1),
    slug TEXT NOT NULL,
    parent_id INTEGER,
    data TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('save', 'restore', 'clear', 'migrate')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entry_id, revision)
  ) WITHOUT ROWID;
  INSERT INTO cms_entry_revisions_next SELECT entry_id, revision, schema_version, slug, parent_id, data, action, created_by, created_at FROM cms_entry_revisions;
  DROP TABLE cms_entry_revisions;
  ALTER TABLE cms_entry_revisions_next RENAME TO cms_entry_revisions;`,
    },
    {
      // The publication date (SPEC §7.1): the first publish sets it, nothing else changes it, and public lists sort by
      // it. `published_at` stays: it is when the live revision was published, and the table's CHECK needs it.
      name: 'cms_0012_publication_date',
      sql: `ALTER TABLE cms_entries ADD COLUMN first_published_at TEXT;
  UPDATE cms_entries SET first_published_at = published_at;
  CREATE INDEX cms_entries_public_date ON cms_entries(type_id, first_published_at, id) WHERE published_revision IS NOT NULL;`,
    },
    {
      // Which media and entries each draft and published revision uses (entries/references.ts keeps it), backfilled
      // from the image and relation fields of the active definitions.
      name: 'cms_0013_references',
      sql: `CREATE TABLE cms_references (
    entry_id INTEGER NOT NULL REFERENCES cms_entries(id) ON DELETE CASCADE,
    side TEXT NOT NULL CHECK(side IN ('draft', 'published')),
    field TEXT NOT NULL,
    target_kind TEXT NOT NULL CHECK(target_kind IN ('media', 'entry')),
    target_id INTEGER NOT NULL,
    public INTEGER NOT NULL CHECK(public IN (0, 1)),
    PRIMARY KEY (entry_id, side, field, target_kind, target_id)
  ) WITHOUT ROWID;
  CREATE INDEX cms_references_target ON cms_references(target_kind, target_id, side, public);
  INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public)
  SELECT s.entry_id, s.side, json_extract(f.value, '$.name'),
    CASE json_extract(f.value, '$.type') WHEN 'image' THEN 'media' ELSE 'entry' END,
    json_extract(s.data, '$.' || json_extract(f.value, '$.name')),
    coalesce(json_extract(f.value, '$.public'), 0)
  FROM (
    SELECT e.id AS entry_id, e.type_id, 'draft' AS side, v.data FROM cms_entries e
      JOIN cms_entry_revisions v ON v.entry_id = e.id AND v.revision = e.revision
    UNION ALL
    SELECT e.id, e.type_id, 'published', v.data FROM cms_entries e
      JOIN cms_entry_revisions v ON v.entry_id = e.id AND v.revision = e.published_revision
  ) s
  JOIN cms_types t ON t.id = s.type_id
  JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version
  JOIN json_each(r.definition, '$.fields') f
  WHERE json_extract(f.value, '$.type') IN ('image', 'relation')
    AND json_type(s.data, '$.' || json_extract(f.value, '$.name')) = 'integer';`,
    },
    {
      // A media library page reads only its own rows: an index for the default order, and a kept count of records.
      // A backup restores rows before it creates triggers, so the count is not doubled.
      name: 'cms_0014_media_library',
      sql: `CREATE INDEX cms_media_created ON cms_media(created_at, id);
  CREATE TABLE cms_media_total (id INTEGER PRIMARY KEY CHECK(id = 1), total INTEGER NOT NULL);
  INSERT INTO cms_media_total (id, total) SELECT 1, count(*) FROM cms_media;
  CREATE TRIGGER cms_media_added AFTER INSERT ON cms_media BEGIN UPDATE cms_media_total SET total = total + 1; END;
  CREATE TRIGGER cms_media_removed AFTER DELETE ON cms_media BEGIN UPDATE cms_media_total SET total = total - 1; END;`,
    },
    {
      // Images written in Markdown fields (`![alt](/media/ID)`) now count as uses. Text saved before this could already
      // hold them: index them. Each match is read from what follows `](/media/`, with an image opening before it.
      name: 'cms_0015_text_images',
      sql: `WITH RECURSIVE texts AS (
    SELECT s.entry_id, s.side, json_extract(f.value, '$.name') AS field, coalesce(json_extract(f.value, '$.public'), 0) AS public,
      replace(json_extract(s.data, '$.' || json_extract(f.value, '$.name')), '](<', '](') AS body
    FROM (
      SELECT e.id AS entry_id, e.type_id, 'draft' AS side, v.data FROM cms_entries e
        JOIN cms_entry_revisions v ON v.entry_id = e.id AND v.revision = e.revision
      UNION ALL
      SELECT e.id, e.type_id, 'published', v.data FROM cms_entries e
        JOIN cms_entry_revisions v ON v.entry_id = e.id AND v.revision = e.published_revision
    ) s
    JOIN cms_types t ON t.id = s.type_id
    JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version
    JOIN json_each(r.definition, '$.fields') f
    WHERE json_extract(f.value, '$.type') = 'markdown'
  ), found(entry_id, side, field, public, head, rest) AS (
    SELECT entry_id, side, field, public, substr(body, 1, instr(body, '](/media/') - 1), substr(body, instr(body, '](/media/') + 9)
      FROM texts WHERE instr(body, '](/media/') > 0
    UNION ALL
    SELECT entry_id, side, field, public, substr(rest, 1, instr(rest, '](/media/') - 1), substr(rest, instr(rest, '](/media/') + 9)
      FROM found WHERE instr(rest, '](/media/') > 0
  )
  INSERT OR IGNORE INTO cms_references (entry_id, side, field, target_kind, target_id, public)
  SELECT entry_id, side, field, 'media', CAST(rest AS INTEGER), public FROM found
  WHERE instr(head, '![') > 0 AND substr(rest, 1, 1) BETWEEN '1' AND '9'
    AND substr(rest, length(CAST(CAST(rest AS INTEGER) AS TEXT)) + 1, 1) IN (')', ' ', '>');`,
    },
    {
      // What the owner sets for the whole site, one JSON value per key: 'menu.header', 'menu.footer', 'home'. No row
      // means nothing was saved: the site shows what it showed before.
      name: 'cms_0016_site',
      sql: `CREATE TABLE cms_site (key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(length(value) <= 65536));`,
    },
    {
      // The "Di mesin pencari" settings of each revision, as JSON; null when the owner set none.
      name: 'cms_0017_seo',
      sql: `ALTER TABLE cms_entry_revisions ADD COLUMN seo TEXT CHECK(seo IS NULL OR length(seo) <= 2000);`,
    },
    // The page of a category, where nothing of the owner is in the way.
    { name: 'cms_0018_category_pages', sql: CATEGORY_PAGES_SQL },
    {
      // Addresses that entries have left, each with the entry to send a visitor to.
      name: 'cms_0019_redirects',
      sql: `CREATE TABLE cms_redirects (
    path TEXT PRIMARY KEY CHECK(length(path) <= 2000),
    entry_id INTEGER NOT NULL REFERENCES cms_entries(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX cms_redirects_entry ON cms_redirects(entry_id);`,
    },
    // The templates Ruang wrote and may remake (SPEC §7.6), and the old addresses of type lists.
    { name: 'cms_0020_standard_pages', sql: STANDARD_PAGES_SQL },
  ],
  rpc: {
    cmsListContentTypes: read(({ sql }: RpcContext) => contentTypes.listContentTypes(sql)),
    cmsGetContentType: read(({ sql }: RpcContext, id: string) => contentTypes.getContentType(sql, id)),
    cmsDryRunContentType: read(({ sql }: RpcContext, definition: unknown) => contentTypes.dryRunContentType(sql, definition)),
    cmsActivateContentType: write((ctx: RpcContext, definition: unknown, expectedSchemaVersion: number, userId: number) =>
      atomic(ctx, sql => contentTypes.activateContentType(sql, definition, expectedSchemaVersion, userId))),
    cmsDeleteType: write((ctx: RpcContext, id: string) => atomic(ctx, sql => removal.deleteType(sql, id))),
    cmsDeleteTemplate: write((ctx: RpcContext, id: string) => atomic(ctx, sql => templates.deleteTemplate(sql, id))),
    cmsDeleteMigration: write((ctx: RpcContext, id: number) => atomic(ctx, sql => migrations.deleteMigration(sql, id))),
    cmsDrawType: read(({ sql }: RpcContext, sample: typeForm.PageSample) => typeForm.samplePage(sql, sample)),
    cmsTypeInfo: read(({ sql }: RpcContext, id: string) => typeForm.typeInfo(sql, id)),
    cmsPlanType: read(({ sql }: RpcContext, save: TypeSave) => typeForm.previewType(sql, save)),
    cmsSaveType: write((ctx: RpcContext, save: TypeSave, userId: number) => atomic(ctx, sql => typeForm.saveType(sql, save, userId))),
    cmsListEntries: read(({ sql }: RpcContext, typeId: string, search: string) => entries.listEntries(sql, typeId, search)),
    cmsGetEntry: read(({ sql }: RpcContext, id: number) => entries.getEntry(sql, id)),
    cmsFindPublishedEntry: read(({ sql }: RpcContext, typeId: string, path: string) => entries.findPublishedEntry(sql, typeId, path)),
    cmsCreateEntry: write((ctx: RpcContext, typeId: string, input: EntryInput, userId: number) => atomic(ctx, sql => entries.createEntry(sql, typeId, input, userId))),
    cmsSaveEntryDraft: write((ctx: RpcContext, id: number, input: EntryInput, expected: number, userId: number) =>
      atomic(ctx, sql => entries.saveEntryDraft(sql, id, input, expected, userId))),
    cmsSaveAndPublishEntry: write((ctx: RpcContext, id: number, input: EntryInput, expected: number, userId: number) =>
      atomic(ctx, sql => entries.saveAndPublishEntry(sql, id, input, expected, userId))),
    cmsCreateAndPublishEntry: write((ctx: RpcContext, typeId: string, input: EntryInput, userId: number) => atomic(ctx, sql => entries.createAndPublishEntry(sql, typeId, input, userId))),
    cmsPreviewEntry: read(({ sql }: RpcContext, id: number) => framed(sql, templates.previewEntry(sql, id))),
    cmsEntryAddress: read(({ sql }: RpcContext, id: number) => templates.entryAddress(sql, id)),
    cmsPublishEntry: write((ctx: RpcContext, id: number, expected: number) => atomic(ctx, sql => entries.publishEntry(sql, id, expected))),
    cmsUnpublishEntry: write((ctx: RpcContext, id: number, expected: number) => atomic(ctx, sql => entries.unpublishEntry(sql, id, expected))),
    cmsRestoreEntryRevision: write((ctx: RpcContext, id: number, revision: number, expected: number, userId: number) =>
      atomic(ctx, sql => entries.restoreEntryRevision(sql, id, revision, expected, userId))),
    cmsListMedia: read(({ sql }: RpcContext, search: string) => media.listMedia(sql, search)),
    cmsGetMedia: read(({ sql }: RpcContext, id: number) => media.getMedia(sql, id)),
    cmsAdminMediaObject: read(({ sql }: RpcContext, id: number) => media.adminMediaObject(sql, id)),
    cmsPublicMediaObject: read(({ sql }: RpcContext, id: number) => media.publicMediaObject(sql, id)),
    cmsMediaKeys: read(({ sql }: RpcContext) => media.mediaKeys(sql)),
    cmsCreateMedia: write(({ sql }: RpcContext, object: media.MediaObject, userId: number) => media.createMedia(sql, object, userId)),
    cmsDeleteMedia: write(({ sql }: RpcContext, id: number) => media.deleteMedia(sql, id)),
    cmsListTemplates: read(({ sql }: RpcContext) => templates.listTemplates(sql)),
    cmsGetTemplate: read(({ sql }: RpcContext, id: string) => templates.getTemplate(sql, id)),
    cmsCreateTemplate: write((ctx: RpcContext, document: unknown, userId: number) => atomic(ctx, sql => templates.createTemplate(sql, document, userId))),
    cmsSaveTemplateDraft: write((ctx: RpcContext, id: string, document: unknown, expected: number, userId: number) =>
      atomic(ctx, sql => templates.saveTemplateDraft(sql, id, document, expected, userId))),
    cmsPublishTemplate: write((ctx: RpcContext, id: string, expected: number) => atomic(ctx, sql => templates.publishTemplate(sql, id, expected))),
    cmsRestoreTemplateRevision: write((ctx: RpcContext, id: string, revision: number, expected: number, userId: number) =>
      atomic(ctx, sql => templates.restoreTemplateRevision(sql, id, revision, expected, userId))),
    cmsPreviewTemplate: read(({ sql }: RpcContext, id: string, options: { entry?: number; revision?: number }) => framed(sql, templates.previewTemplate(sql, id, options))),
    cmsListBindings: read(({ sql }: RpcContext) => templates.listBindings(sql)),
    cmsCreateBinding: write(({ sql }: RpcContext, pattern: string, templateId: string, userId: number) => templates.createBinding(sql, pattern, templateId, userId)),
    cmsDeleteBinding: write(({ sql }: RpcContext, id: number) => templates.deleteBinding(sql, id)),
    cmsResolvePath: read(({ sql }: RpcContext, path: string, page?: number) => site.resolvePublic(sql, path, page)),
    cmsSitemap: read(({ sql }: RpcContext) => listing.sitemap(sql)),
    cmsFeed: read(({ sql }: RpcContext) => listing.feed(sql)),
    cmsSiteFrame: read(({ sql }: RpcContext) => site.siteFrame(sql)),
    cmsSitePreview: read(({ sql }: RpcContext, value: { menus?: unknown; home?: unknown; look?: unknown }) => site.previewSite(sql, value)),
    cmsSaveLook: write((ctx: RpcContext, value: unknown, userId: number) => atomic(ctx, sql => site.saveLook(sql, value, userId))),
    cmsSiteSettings: read(({ sql }: RpcContext) => site.siteSettings(sql)),
    cmsSaveMenus: write((ctx: RpcContext, value: unknown) => atomic(ctx, sql => site.saveMenus(sql, value))),
    cmsSaveHome: write((ctx: RpcContext, value: unknown, userId: number) => atomic(ctx, sql => site.saveHome(sql, value, userId))),
    cmsListMigrations: read(({ sql }: RpcContext) => migrations.listMigrations(sql)),
    cmsGetMigration: read(({ sql }: RpcContext, id: number) => migrations.getMigration(sql, id)),
    cmsDryRunMigration: read(({ sql }: RpcContext, id: number) => migrations.dryRunMigration(sql, id)),
    cmsCreateMigration: write((ctx: RpcContext, document: unknown, userId: number) => atomic(ctx, sql => migrations.createMigration(sql, document, userId))),
    cmsSaveMigrationDraft: write((ctx: RpcContext, id: number, document: unknown, expected: number, userId: number) =>
      atomic(ctx, sql => migrations.saveMigrationDraft(sql, id, document, expected, userId))),
    cmsActivateMigration: write((ctx: RpcContext, id: number, revision: number, expectedSchemaVersion: number, token: string, userId: number) =>
      atomic(ctx, sql => migrations.activateMigration(sql, id, revision, expectedSchemaVersion, token, userId))),
    cmsDeleteEntry: write((ctx: RpcContext, id: number, expected: number, userId: number) => atomic(ctx, sql => entries.deleteEntry(sql, id, expected, userId))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
