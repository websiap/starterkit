// Ruang CMS: content types defined in JSON, plus the legacy posts, categories, and hierarchical pages (removed in
// Phase 3). Its migrations and its Durable Object RPC methods; logic lives in content-types/, posts/, categories/, and
// pages/ (each `server.ts`). Writes run inside the backup write lock.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as posts from './posts/server'
import * as categories from './categories/server'
import * as pages from './pages/server'
import * as contentTypes from './content-types/server'
import type { PostInput } from './posts/contract'
import type { Category } from './categories/contract'
import type { PageInput } from './pages/contract'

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
    cmsActivateContentType: write(({ sql }: RpcContext, definition: unknown, expectedSchemaVersion: number, userId: number) =>
      contentTypes.activateContentType(sql, definition, expectedSchemaVersion, userId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
