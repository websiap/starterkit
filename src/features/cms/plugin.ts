// Ruang CMS: content types defined in JSON, plus the legacy posts, categories, and hierarchical pages (removed in
// Phase 3). Its migrations and its Durable Object RPC methods; logic lives in content-types/, posts/, categories/, and
// pages/ (each `server.ts`). Writes run inside the backup write lock.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as posts from './posts/server'
import * as categories from './categories/server'
import * as pages from './pages/server'
import * as contentTypes from './content-types/server'
import * as entries from './entries/server'
import type { EntryInput } from './entries/contract'
import * as media from './media/server'
import * as templates from './templates/server'
import type { PostInput } from './posts/contract'
import type { Category } from './categories/contract'
import type { PageInput } from './pages/contract'

// Content type and entry writes touch several rows: run each in one SQLite transaction so a failure leaves nothing.
const atomic = <T>({ storage }: RpcContext, run: (sql: SqlStorage) => T) => storage.transactionSync(() => run(storage.sql))

const plugin = definePlugin({
  name: 'cms',
  after: ['auth'],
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
  ],
  rpc: {
    cmsListPosts: read(({ sql }: RpcContext, search: string) => posts.listPosts(sql, search)),
    cmsGetPost: read(({ sql }: RpcContext, id: number) => posts.getPost(sql, id)),
    cmsPostStats: read(({ sql }: RpcContext) => posts.postStats(sql)),
    cmsListPublishedPosts: read(({ sql }: RpcContext) => posts.listPublishedPosts(sql)),
    cmsFindPublishedPost: read(({ sql }: RpcContext, slug: string) => posts.findPublishedPost(sql, slug)),
    cmsSavePost: write(({ sql }: RpcContext, input: PostInput, id?: number) => posts.savePost(sql, input, id)),
    cmsDeletePost: write(({ sql }: RpcContext, id: number) => posts.deletePost(sql, id)),
    cmsListCategories: read(({ sql }: RpcContext) => categories.listCategories(sql)),
    cmsSaveCategory: write(({ sql }: RpcContext, input: Pick<Category, 'name' | 'slug'>, id?: number) => categories.saveCategory(sql, input, id)),
    cmsDeleteCategory: write(({ sql }: RpcContext, id: number) => categories.deleteCategory(sql, id)),
    cmsListPages: read(({ sql }: RpcContext) => pages.listPages(sql)),
    cmsFindPublishedPage: read(({ sql }: RpcContext, path: string) => pages.findPublishedPage(sql, path)),
    cmsSavePage: write(({ sql }: RpcContext, input: PageInput, id?: number) => pages.savePage(sql, input, id)),
    cmsDeletePage: write(({ sql }: RpcContext, id: number) => pages.deletePage(sql, id)),
    cmsListContentTypes: read(({ sql }: RpcContext) => contentTypes.listContentTypes(sql)),
    cmsGetContentType: read(({ sql }: RpcContext, id: string) => contentTypes.getContentType(sql, id)),
    cmsDryRunContentType: read(({ sql }: RpcContext, definition: unknown) => contentTypes.dryRunContentType(sql, definition)),
    cmsActivateContentType: write((ctx: RpcContext, definition: unknown, expectedSchemaVersion: number, userId: number) =>
      atomic(ctx, sql => contentTypes.activateContentType(sql, definition, expectedSchemaVersion, userId))),
    cmsListEntries: read(({ sql }: RpcContext, typeId: string, search: string) => entries.listEntries(sql, typeId, search)),
    cmsGetEntry: read(({ sql }: RpcContext, id: number) => entries.getEntry(sql, id)),
    cmsFindPublishedEntry: read(({ sql }: RpcContext, typeId: string, path: string) => entries.findPublishedEntry(sql, typeId, path)),
    cmsCreateEntry: write((ctx: RpcContext, typeId: string, input: EntryInput, userId: number) => atomic(ctx, sql => entries.createEntry(sql, typeId, input, userId))),
    cmsSaveEntryDraft: write((ctx: RpcContext, id: number, input: EntryInput, expected: number, userId: number) =>
      atomic(ctx, sql => entries.saveEntryDraft(sql, id, input, expected, userId))),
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
    cmsPreviewTemplate: read(({ sql }: RpcContext, id: string, options: { entry?: number; revision?: number }) => templates.previewTemplate(sql, id, options)),
    cmsListBindings: read(({ sql }: RpcContext) => templates.listBindings(sql)),
    cmsCreateBinding: write(({ sql }: RpcContext, pattern: string, templateId: string, userId: number) => templates.createBinding(sql, pattern, templateId, userId)),
    cmsDeleteBinding: write(({ sql }: RpcContext, id: number) => templates.deleteBinding(sql, id)),
    cmsResolvePath: read(({ sql }: RpcContext, path: string) => templates.resolvePath(sql, path)),
    cmsDeleteEntry: write((ctx: RpcContext, id: number, expected: number, userId: number) => atomic(ctx, sql => entries.deleteEntry(sql, id, expected, userId))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
