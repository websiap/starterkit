// The plugin's migrations (docs/feedback/SPEC.md, "Data"). Append only: never edit, rename, or reorder one a database may
// have applied. A column that points to a table of a later phase comes with that phase's migration.
import type { Migration } from '@/server/migrations'

// Every root table has `product_id` and indexes led by it. Times are UTC milliseconds. Every reference to `users` is
// ON DELETE SET NULL: who wrote a row stays known through `source` (posts) and `author_kind` (comments).
const CORE = `CREATE TABLE fb_products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    widget_domains TEXT NOT NULL DEFAULT '',
    sso_secret TEXT,
    ai_enabled INTEGER NOT NULL DEFAULT 1 CHECK(ai_enabled IN (0, 1)),
    ai_model TEXT,
    settings TEXT NOT NULL DEFAULT '{}',
    position INTEGER NOT NULL,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE fb_product_logos (
    product_id INTEGER PRIMARY KEY REFERENCES fb_products(id),
    content_type TEXT NOT NULL,
    bytes BLOB NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE fb_visitors (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    kind TEXT NOT NULL CHECK(kind IN ('guest', 'sso')),
    external_id TEXT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    merged_into INTEGER REFERENCES fb_visitors(id),
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    UNIQUE (product_id, external_id)
  );
  CREATE INDEX fb_visitors_seen ON fb_visitors(product_id, last_seen_at DESC);
  CREATE TABLE fb_visitor_tokens (
    token_hash TEXT PRIMARY KEY,
    visitor_id INTEGER NOT NULL REFERENCES fb_visitors(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX fb_visitor_tokens_visitor ON fb_visitor_tokens(visitor_id);
  CREATE TABLE fb_boards (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0, 1)),
    accepts_posts INTEGER NOT NULL DEFAULT 1 CHECK(accepts_posts IN (0, 1)),
    created_at INTEGER NOT NULL,
    UNIQUE (product_id, slug)
  );
  CREATE TABLE fb_posts (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    board_id INTEGER NOT NULL REFERENCES fb_boards(id),
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'review' CHECK(status IN ('review', 'planned', 'progress', 'done', 'closed')),
    status_changed_at INTEGER NOT NULL,
    author_visitor_id INTEGER REFERENCES fb_visitors(id) ON DELETE SET NULL,
    author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    source TEXT NOT NULL CHECK(source IN ('portal', 'widget', 'agent', 'staff', 'mcp')),
    merged_into INTEGER REFERENCES fb_posts(id),
    pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0, 1)),
    vote_count INTEGER NOT NULL DEFAULT 0,
    comment_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (product_id, slug)
  );
  CREATE INDEX fb_posts_board ON fb_posts(product_id, board_id, status, vote_count DESC);
  CREATE INDEX fb_posts_status ON fb_posts(product_id, status, status_changed_at DESC);
  CREATE INDEX fb_posts_merged ON fb_posts(merged_into) WHERE merged_into IS NOT NULL;
  CREATE INDEX fb_posts_visitor ON fb_posts(author_visitor_id) WHERE author_visitor_id IS NOT NULL;
  CREATE INDEX fb_posts_user ON fb_posts(author_user_id) WHERE author_user_id IS NOT NULL;
  CREATE TABLE fb_votes (
    post_id INTEGER NOT NULL REFERENCES fb_posts(id) ON DELETE CASCADE,
    visitor_id INTEGER NOT NULL REFERENCES fb_visitors(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, visitor_id)
  );
  CREATE INDEX fb_votes_visitor ON fb_votes(visitor_id);
  CREATE TABLE fb_comments (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES fb_posts(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES fb_comments(id) ON DELETE CASCADE,
    author_kind TEXT NOT NULL CHECK(author_kind IN ('visitor', 'staff')),
    author_visitor_id INTEGER REFERENCES fb_visitors(id) ON DELETE SET NULL,
    author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL,
    internal INTEGER NOT NULL DEFAULT 0 CHECK(internal IN (0, 1)),
    created_at INTEGER NOT NULL,
    edited_at INTEGER,
    deleted_at INTEGER
  );
  CREATE INDEX fb_comments_post ON fb_comments(post_id, created_at);
  CREATE INDEX fb_comments_visitor ON fb_comments(author_visitor_id) WHERE author_visitor_id IS NOT NULL;
  CREATE INDEX fb_comments_user ON fb_comments(author_user_id) WHERE author_user_id IS NOT NULL;
  CREATE VIRTUAL TABLE fb_posts_fts USING fts5(title, body, product_id UNINDEXED, tokenize = 'trigram');
  CREATE TRIGGER fb_posts_fts_ai AFTER INSERT ON fb_posts BEGIN
    INSERT INTO fb_posts_fts (rowid, title, body, product_id) VALUES (NEW.id, NEW.title, NEW.body, NEW.product_id);
  END;
  CREATE TRIGGER fb_posts_fts_au AFTER UPDATE OF title, body ON fb_posts BEGIN
    DELETE FROM fb_posts_fts WHERE rowid = OLD.id;
    INSERT INTO fb_posts_fts (rowid, title, body, product_id) VALUES (NEW.id, NEW.title, NEW.body, NEW.product_id);
  END;
  CREATE TRIGGER fb_posts_fts_ad AFTER DELETE ON fb_posts BEGIN
    DELETE FROM fb_posts_fts WHERE rowid = OLD.id;
  END;
  CREATE TABLE fb_jobs (
    id INTEGER PRIMARY KEY,
    product_id INTEGER REFERENCES fb_products(id),
    kind TEXT NOT NULL,
    run_at INTEGER NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  );
  CREATE INDEX fb_jobs_run ON fb_jobs(run_at);
  CREATE TABLE fb_rate (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  );
  CREATE INDEX fb_rate_reset ON fb_rate(reset_at);`

export const migrations: Migration[] = [{ name: 'feedback_0001_core', sql: CORE }]
