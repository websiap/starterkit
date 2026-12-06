// The blog (docs/blog/SPEC.md): posts, categories, tags. Serves `/` and `/admin` in place of the disabled `home`
// plugin. Migrations are named `blog_*`, RPC methods start with `blog`, tables with `blog_`.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CategoryInput, PostInput } from './contract'
import * as blog from './server'
import * as media from './media/server'
import * as pages from './pages/server'
import * as agent from './agent'
import type { PageInput } from './pages/contract'
import type { MediaObject } from './media/server'

const plugin = definePlugin({
  name: 'blog',
  after: ['auth', 'settings'],
  // The agent upload (SPEC §5): a raw image body with a Bearer upload ticket, no browser session.
  serverApi: { prefix: '/api/blog-upload' },
  migrations: [
    {
      name: 'blog_0001_posts',
      sql: `CREATE TABLE blog_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300)
  );
  CREATE UNIQUE INDEX blog_categories_name ON blog_categories(name COLLATE NOCASE);
  CREATE TABLE blog_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160)
  );
  CREATE UNIQUE INDEX blog_tags_name ON blog_tags(name COLLATE NOCASE);
  CREATE TABLE blog_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160),
    excerpt TEXT NOT NULL DEFAULT '' CHECK(length(excerpt) <= 300),
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 100000),
    summary TEXT NOT NULL DEFAULT '',
    reading_minutes INTEGER NOT NULL DEFAULT 1,
    cover_id INTEGER,
    cover_alt TEXT NOT NULL DEFAULT '' CHECK(length(cover_alt) <= 200),
    category_id INTEGER REFERENCES blog_categories(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    published_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(status = 'draft' OR published_at IS NOT NULL)
  );
  CREATE INDEX blog_posts_public ON blog_posts(status, published_at DESC);
  CREATE INDEX blog_posts_category ON blog_posts(category_id, published_at DESC);
  CREATE INDEX blog_posts_updated ON blog_posts(updated_at DESC);
  CREATE TABLE blog_post_tags (
    post_id INTEGER NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES blog_tags(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (post_id, tag_id)
  ) WITHOUT ROWID;
  CREATE INDEX blog_post_tags_tag ON blog_post_tags(tag_id, post_id);`,
    },
    {
      name: 'blog_0002_media',
      sql: `CREATE TABLE blog_media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL CHECK(length(file_name) BETWEEN 1 AND 200),
    content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')),
    size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 5242880),
    alt TEXT NOT NULL DEFAULT '' CHECK(length(alt) <= 200),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX blog_media_created ON blog_media(created_at DESC);
  CREATE TABLE blog_media_uses (
    media_id INTEGER NOT NULL REFERENCES blog_media(id),
    owner TEXT NOT NULL CHECK(owner IN ('post', 'page')),
    owner_id INTEGER NOT NULL,
    PRIMARY KEY (media_id, owner, owner_id)
  ) WITHOUT ROWID;
  CREATE INDEX blog_media_uses_owner ON blog_media_uses(owner, owner_id);`,
    },
    {
      name: 'blog_0003_pages',
      sql: `CREATE TABLE blog_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160),
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    menu_order INTEGER CHECK(menu_order IS NULL OR menu_order BETWEEN 0 AND 999),
    published_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(status = 'draft' OR published_at IS NOT NULL)
  );
  CREATE INDEX blog_pages_menu ON blog_pages(menu_order) WHERE menu_order IS NOT NULL;`,
    },
    {
      // Every post is indexed (rowid = post id); search filters by visibility when it queries. Triggers keep the
      // index in step with every write to blog_posts, in the same transaction.
      name: 'blog_0004_search',
      sql: `CREATE VIRTUAL TABLE blog_search USING fts5(title, excerpt, body, tokenize = 'unicode61 remove_diacritics 2');
  INSERT INTO blog_search (rowid, title, excerpt, body) SELECT id, title, excerpt, body FROM blog_posts;
  CREATE TRIGGER blog_search_ai AFTER INSERT ON blog_posts BEGIN INSERT INTO blog_search (rowid, title, excerpt, body) VALUES (NEW.id, NEW.title, NEW.excerpt, NEW.body); END;
  CREATE TRIGGER blog_search_au AFTER UPDATE OF title, excerpt, body ON blog_posts BEGIN DELETE FROM blog_search WHERE rowid = OLD.id; INSERT INTO blog_search (rowid, title, excerpt, body) VALUES (NEW.id, NEW.title, NEW.excerpt, NEW.body); END;
  CREATE TRIGGER blog_search_ad AFTER DELETE ON blog_posts BEGIN DELETE FROM blog_search WHERE rowid = OLD.id; END;`,
    },
  ],
  rpc: {
    // Admin: posts
    blogListPosts: read(({ sql }: RpcContext, search: string) => blog.listPosts(sql, search)),
    blogGetPost: read(({ sql }: RpcContext, id: number) => blog.getPost(sql, id)),
    blogPostStats: read(({ sql }: RpcContext) => blog.postStats(sql)),
    blogSavePost: write(({ storage }: RpcContext, input: PostInput, id: number | null, expected: string | null) => blog.savePost(storage, input, id, expected)),
    blogPublishPost: write(({ storage }: RpcContext, id: number, expected: string, publishedAt: string | null) => blog.publishPost(storage, id, expected, publishedAt)),
    blogUnpublishPost: write(({ storage }: RpcContext, id: number, expected: string) => blog.unpublishPost(storage, id, expected)),
    blogDeletePost: write(({ storage }: RpcContext, id: number) => blog.deletePost(storage, id)),
    // Admin: categories and tags
    blogListCategories: read(({ sql }: RpcContext) => blog.listCategories(sql)),
    blogSaveCategory: write(({ sql }: RpcContext, input: CategoryInput, id: number | null) => blog.saveCategory(sql, input, id)),
    blogDeleteCategory: write(({ sql }: RpcContext, id: number) => blog.deleteCategory(sql, id)),
    blogListTags: read(({ sql }: RpcContext) => blog.listTags(sql)),
    blogSaveTag: write(({ sql }: RpcContext, input: { name: string; slug: string }, id: number | null) => blog.saveTag(sql, input, id)),
    blogDeleteTag: write(({ sql }: RpcContext, id: number) => blog.deleteTag(sql, id)),
    // Media: metadata and uses (bytes in R2, written by the Worker around these calls)
    blogListMedia: read(({ sql }: RpcContext, search: string) => media.listMedia(sql, search)),
    blogGetMedia: read(({ sql }: RpcContext, id: number) => media.getMedia(sql, id)),
    blogCreateMedia: write(({ sql }: RpcContext, object: MediaObject, alt: string, userId: number | null) => media.createMedia(sql, object, alt, userId)),
    blogSetMediaAlt: write(({ sql }: RpcContext, id: number, alt: string) => media.setMediaAlt(sql, id, alt)),
    blogDeleteMedia: write(({ sql }: RpcContext, id: number) => media.deleteMedia(sql, id)),
    blogAdminMediaObject: read(({ sql }: RpcContext, id: number) => media.adminMediaObject(sql, id)),
    blogPublicMediaObject: read(({ sql }: RpcContext, id: number) => media.publicMediaObject(sql, id)),
    blogMediaKeys: read(({ sql }: RpcContext) => media.mediaKeys(sql)),
    // Pages
    blogListPages: read(({ sql }: RpcContext) => pages.listPages(sql)),
    blogGetPage: read(({ sql }: RpcContext, id: number) => pages.getPage(sql, id)),
    blogSavePage: write(({ storage }: RpcContext, input: PageInput, id: number | null, expected: string | null, reserved: string[]) => pages.savePage(storage, input, id, expected, reserved)),
    blogSetPageStatus: write(({ storage }: RpcContext, id: number, expected: string, status: 'draft' | 'published') => pages.setPageStatus(storage, id, expected, status)),
    blogDeletePage: write(({ storage }: RpcContext, id: number) => pages.deletePage(storage, id)),
    blogPublicPage: read(({ sql }: RpcContext, slug: string) => pages.publicPage(sql, slug)),
    blogPreviewPage: read(({ sql }: RpcContext, id: number) => pages.previewPage(sql, id)),
    blogMenuPages: read(({ sql }: RpcContext) => pages.menuPages(sql)),
    blogVisiblePages: read(({ sql }: RpcContext) => pages.visiblePages(sql)),
    // AI agents (MCP): upload tickets in memory, appearance presets, the public origin
    blogMediaUploadTicket: write(({ sql, state }: RpcContext, userId: number, alt: string, fileName: string) => agent.issueUploadTicket(sql, state, userId, alt, fileName)),
    blogRedeemUploadTicket: write(({ sql, state }: RpcContext, ticket: unknown) => agent.redeemUploadTicket(sql, state, ticket)),
    blogSetAppearance: write(({ storage }: RpcContext, userId: number, changes: Partial<Record<agent.AppearanceKey, unknown>>) => agent.setAppearance(storage, userId, changes)),
    blogAgentSettings: read(({ sql }: RpcContext) => agent.agentSettings(sql)),
    // Public: visible content only
    blogPublicPosts: read(({ sql }: RpcContext, page: number) => blog.publicPosts(sql, page)),
    blogPublicPost: read(({ sql }: RpcContext, slug: string) => blog.publicPost(sql, slug)),
    blogPublicCategory: read(({ sql }: RpcContext, slug: string, page: number) => blog.publicCategory(sql, slug, page)),
    blogPublicTag: read(({ sql }: RpcContext, slug: string, page: number) => blog.publicTag(sql, slug, page)),
    blogPublicTopics: read(({ sql }: RpcContext) => blog.publicTopics(sql)),
    blogPublicArchive: read(({ sql }: RpcContext) => blog.publicArchive(sql)),
    blogPublicSearch: read(({ sql }: RpcContext, query: string, page: number) => blog.publicSearch(sql, query, page)),
    blogPublicLayout: read(({ sql }: RpcContext, withTopics: boolean) => ({ menu: pages.menuPages(sql), topics: withTopics ? blog.publicTopics(sql) : null })),
    blogFeedPosts: read(({ sql }: RpcContext) => blog.feedPosts(sql)),
    blogSitemap: read(({ sql }: RpcContext) => ({ posts: blog.sitemapPosts(sql), pages: pages.visiblePages(sql), topics: blog.publicTopics(sql) })),
    blogPreviewPost: read(({ sql }: RpcContext, id: number) => blog.previewPost(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
