import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import type { ArticleInput, SendInput } from './article'
import * as articles from './articles'
import type { PostChange, PostsQuery } from './contract'
import * as send from './send'
import * as posts from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

// Posts and pages of the WordPress sites (SPEC section 14), read from the site while the tab is open and kept in no table; and
// Tulisan (section 15), articles written here and sent to sites as new posts.
const plugin = definePlugin({
  name: 'siteposts',
  after: ['sites', 'sitebackup'],
  migrations: [
    {
      name: 'siteposts_0001_articles',
      sql: `CREATE TABLE pst_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL DEFAULT '',
    doc TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}' CHECK(json_valid(doc)),
    excerpt TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tags)),
    alt TEXT NOT NULL DEFAULT '',
    image_bytes INTEGER,
    image_sha256 TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );

  -- The featured image, a JPEG of at most 1.5 MB. Apart from the article, so its rows can be left out of the dashboard's backup.
  CREATE TABLE pst_images (
    article_id INTEGER PRIMARY KEY REFERENCES pst_articles(id) ON DELETE CASCADE,
    data BLOB NOT NULL
  );

  -- One article on one site. key stays the same for every try, so the site makes one post. job_id is the send or the check in
  -- sit_jobs that settles it (no foreign key: old jobs are pruned). site_name outlives the site.
  CREATE TABLE pst_publications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL REFERENCES pst_articles(id) ON DELETE CASCADE,
    site_id INTEGER REFERENCES sit_sites(id) ON DELETE SET NULL,
    site_name TEXT NOT NULL,
    key TEXT NOT NULL,
    author TEXT NOT NULL CHECK(json_valid(author)),
    categories TEXT NOT NULL CHECK(json_valid(categories)),
    send_as TEXT NOT NULL CHECK(send_as IN ('publish', 'draft', 'future')),
    send_at TEXT,
    status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'sent', 'failed', 'unknown')),
    message TEXT NOT NULL DEFAULT '',
    post_id INTEGER,
    link TEXT,
    token_hash TEXT,
    token_expires_at TEXT,
    checks INTEGER NOT NULL DEFAULT 0,
    job_id INTEGER,
    actor TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (article_id, site_id)
  );
  CREATE INDEX pst_publications_site ON pst_publications(site_id);`,
    },
  ],
  // Images would double the size of the dashboard's backup file and hold up its writes; a restored dashboard asks for them again.
  rowlessTables: ['pst_images'],
  // A site's connector fetches a sent article's image here without a session; the route checks the send's one-time token.
  serverApi: { prefix: '/api/article-image' },
  rpc: {
    sitepostsList: steps((ctx: RpcContext, actor: Actor, id: number, query: PostsQuery) => posts.listPosts(ctx, actor, id, query)),
    sitepostsCategories: steps((ctx: RpcContext, actor: Actor, id: number, search: string) => posts.listCategories(ctx, actor, id, search)),
    sitepostsChange: steps((ctx: RpcContext, actor: Actor, id: number, change: PostChange) => posts.changePosts(ctx, actor, id, change)),
    sitepostsArticles: read(({ sql }: RpcContext, actor: Actor) => articles.listArticles(sql, actor)),
    sitepostsArticle: read(({ sql }: RpcContext, actor: Actor, id: number) => articles.getArticle(sql, actor, id)),
    sitepostsArticleImage: read(({ sql }: RpcContext, actor: Actor, id: number) => articles.articleImage(sql, actor, id)),
    sitepostsArticleCreate: write(({ sql }: RpcContext, actor: Actor) => articles.createArticle(sql, actor)),
    sitepostsArticleSave: write(({ sql }: RpcContext, actor: Actor, id: number, version: number, input: ArticleInput) => articles.saveArticle(sql, actor, id, version, input)),
    sitepostsArticleDuplicate: write(({ sql }: RpcContext, actor: Actor, id: number) => articles.duplicateArticle(sql, actor, id)),
    sitepostsArticleRemove: write(({ sql }: RpcContext, actor: Actor, id: number) => articles.removeArticle(sql, actor, id)),
    sitepostsArticleSetImage: write(({ sql }: RpcContext, actor: Actor, id: number, image: { data: Uint8Array; sha256: string } | null) => articles.setArticleImage(sql, actor, id, image)),
    sitepostsSendTargets: read(({ sql }: RpcContext, actor: Actor, id: number) => send.sendTargets(sql, actor, id)),
    sitepostsSendOptions: steps((ctx: RpcContext, actor: Actor, id: number, site: number) => send.sendOptions(ctx, actor, id, site)),
    sitepostsSend: write(({ sql, storage }: RpcContext, actor: Actor, id: number, input: SendInput) => send.sendArticle(sql, storage, actor, id, input)),
    sitepostsCheck: steps((ctx: RpcContext, actor: Actor, id: number, site: number) => send.checkPublication(ctx, actor, id, site)),
    sitepostsImageForSite: read(({ sql }: RpcContext, publication: number, hash: string) => send.imageForSite(sql, publication, hash)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
