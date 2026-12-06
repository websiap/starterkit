// The blog (docs/blog/SPEC.md): posts, categories, tags. Serves `/` and `/admin` in place of the disabled `home`
// plugin. Migrations are named `blog_*`, RPC methods start with `blog`, tables with `blog_`.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CategoryInput, PostInput } from './contract'
import * as blog from './server'

const plugin = definePlugin({
  name: 'blog',
  after: ['auth', 'settings'],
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
    // Public: visible content only
    blogPublicPosts: read(({ sql }: RpcContext, page: number) => blog.publicPosts(sql, page)),
    blogPublicPost: read(({ sql }: RpcContext, slug: string) => blog.publicPost(sql, slug)),
    blogPublicCategory: read(({ sql }: RpcContext, slug: string, page: number) => blog.publicCategory(sql, slug, page)),
    blogPublicTag: read(({ sql }: RpcContext, slug: string, page: number) => blog.publicTag(sql, slug, page)),
    blogPublicTopics: read(({ sql }: RpcContext) => blog.publicTopics(sql)),
    blogPublicArchive: read(({ sql }: RpcContext) => blog.publicArchive(sql)),
    blogPreviewPost: read(({ sql }: RpcContext, id: number) => blog.previewPost(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
