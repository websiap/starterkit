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

// Help center and changelog (phase 2). Chunks are derived from articles but written in the same write as the article and
// kept in backups (FTS5 keeps its own copy of the text, filled by triggers), so a restore needs no rebuild. Every product
// that exists gets the default collection "Mulai"; new products get it from `createProduct`.
const HELP = `CREATE TABLE fb_collections (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0, 1)),
    created_at INTEGER NOT NULL,
    UNIQUE (product_id, slug)
  );
  INSERT INTO fb_collections (product_id, slug, name, description, position, created_at)
    SELECT id, 'mulai', 'Mulai', 'Langkah pertama memakai ' || name || '.', 1, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) FROM fb_products;
  CREATE TABLE fb_articles (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    collection_id INTEGER NOT NULL REFERENCES fb_collections(id),
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    ai_allowed INTEGER NOT NULL DEFAULT 1 CHECK(ai_allowed IN (0, 1)),
    position INTEGER NOT NULL,
    helpful_yes INTEGER NOT NULL DEFAULT 0,
    helpful_no INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    published_at INTEGER,
    UNIQUE (product_id, slug)
  );
  CREATE INDEX fb_articles_collection ON fb_articles(product_id, collection_id, position);
  CREATE TABLE fb_article_votes (
    article_id INTEGER NOT NULL REFERENCES fb_articles(id) ON DELETE CASCADE,
    visitor_id INTEGER NOT NULL REFERENCES fb_visitors(id) ON DELETE CASCADE,
    helpful INTEGER NOT NULL CHECK(helpful IN (0, 1)),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (article_id, visitor_id)
  );
  CREATE INDEX fb_article_votes_visitor ON fb_article_votes(visitor_id);
  CREATE TABLE fb_chunks (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    source TEXT NOT NULL CHECK(source IN ('article', 'web')),
    source_id INTEGER NOT NULL,
    heading TEXT NOT NULL,
    text TEXT NOT NULL,
    position INTEGER NOT NULL
  );
  CREATE INDEX fb_chunks_source ON fb_chunks(product_id, source, source_id, position);
  CREATE VIRTUAL TABLE fb_chunks_fts USING fts5(heading, text, product_id UNINDEXED, tokenize = 'trigram');
  CREATE TRIGGER fb_chunks_fts_ai AFTER INSERT ON fb_chunks BEGIN
    INSERT INTO fb_chunks_fts (rowid, heading, text, product_id) VALUES (NEW.id, NEW.heading, NEW.text, NEW.product_id);
  END;
  CREATE TRIGGER fb_chunks_fts_ad AFTER DELETE ON fb_chunks BEGIN
    DELETE FROM fb_chunks_fts WHERE rowid = OLD.id;
  END;
  CREATE TABLE fb_changelog (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    slug TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    published_at INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (product_id, slug)
  );
  CREATE INDEX fb_changelog_status ON fb_changelog(product_id, status, published_at DESC);
  CREATE INDEX fb_changelog_user ON fb_changelog(created_by) WHERE created_by IS NOT NULL;
  CREATE TABLE fb_changelog_posts (
    changelog_id INTEGER NOT NULL REFERENCES fb_changelog(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES fb_posts(id) ON DELETE CASCADE,
    PRIMARY KEY (changelog_id, post_id)
  );
  CREATE INDEX fb_changelog_posts_post ON fb_changelog_posts(post_id);`

// Widget conversations and the shared Inbox (phase 3). `handoff_rule_id` waits for `fb_rules` (phase 4). Every
// conversation change bumps `last_seq`; messages carry their `seq`, and `client_id` makes a retried send idempotent.
const INBOX = `CREATE TABLE fb_conversations (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    visitor_id INTEGER NOT NULL REFERENCES fb_visitors(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('ai', 'open', 'snoozed', 'closed')),
    subject TEXT NOT NULL DEFAULT '',
    last_seq INTEGER NOT NULL DEFAULT 0,
    last_message_at INTEGER NOT NULL,
    last_visitor_seq INTEGER NOT NULL DEFAULT 0,
    visitor_read_seq INTEGER NOT NULL DEFAULT 0,
    staff_read_seq INTEGER NOT NULL DEFAULT 0,
    snooze_until INTEGER,
    handoff_reason TEXT,
    takeover_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    takeover_pending_since INTEGER,
    page_url TEXT,
    page_title TEXT,
    created_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE INDEX fb_conversations_list ON fb_conversations(product_id, status, last_message_at DESC);
  CREATE INDEX fb_conversations_recent ON fb_conversations(last_message_at DESC);
  CREATE INDEX fb_conversations_visitor ON fb_conversations(visitor_id, last_message_at DESC);
  CREATE INDEX fb_conversations_takeover ON fb_conversations(takeover_by) WHERE takeover_by IS NOT NULL;
  CREATE TABLE fb_messages (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES fb_conversations(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('visitor', 'ai', 'staff', 'system', 'note')),
    author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    client_id TEXT,
    body TEXT NOT NULL,
    cards TEXT NOT NULL DEFAULT '[]',
    files TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    UNIQUE (conversation_id, seq),
    UNIQUE (conversation_id, client_id)
  );
  CREATE INDEX fb_messages_user ON fb_messages(author_user_id) WHERE author_user_id IS NOT NULL;
  ALTER TABLE fb_posts ADD COLUMN conversation_id INTEGER REFERENCES fb_conversations(id) ON DELETE SET NULL;
  CREATE INDEX fb_posts_conversation ON fb_posts(conversation_id) WHERE conversation_id IS NOT NULL;
  CREATE INDEX fb_jobs_kind ON fb_jobs(kind, run_at);`

// The AI agent (phase 4). One run per AI turn; at most one `running` per conversation (checked in the write that starts
// a turn). `post_id` is the feedback a turn created, so a retried tool call returns the same post. Support rules tell
// the agent when to hand off, at most 20 per product (checked on write).
const AGENT = `CREATE TABLE fb_agent_runs (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    conversation_id INTEGER NOT NULL REFERENCES fb_conversations(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('running', 'done', 'failed', 'cancelled')),
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    model TEXT NOT NULL DEFAULT '',
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    tool_calls INTEGER NOT NULL DEFAULT 0,
    handoff INTEGER NOT NULL DEFAULT 0 CHECK(handoff IN (0, 1)),
    post_id INTEGER REFERENCES fb_posts(id) ON DELETE SET NULL,
    error TEXT
  );
  CREATE INDEX fb_agent_runs_product ON fb_agent_runs(product_id, started_at);
  CREATE INDEX fb_agent_runs_conversation ON fb_agent_runs(conversation_id, status);
  CREATE TABLE fb_rules (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    title TEXT NOT NULL,
    when_text TEXT NOT NULL,
    instruction TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX fb_rules_product ON fb_rules(product_id, position);
  ALTER TABLE fb_conversations ADD COLUMN handoff_rule_id INTEGER REFERENCES fb_rules(id) ON DELETE SET NULL;`

// Website as knowledge (phase 5a). A site is read page by page by the alarm (`web_crawl` jobs); its pages' text is
// chunked into `fb_chunks` (`source = 'web'`, `source_id` = the page) in the same write as the page. `crawl` numbers
// the site's crawls: a step of an older crawl writes nothing, and pages not seen in the latest crawl are removed.
const WEB = `CREATE TABLE fb_web_sites (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    url TEXT NOT NULL,
    host TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'idle' CHECK(status IN ('idle', 'crawling')),
    crawl INTEGER NOT NULL DEFAULT 0,
    robots TEXT,
    delay_ms INTEGER NOT NULL DEFAULT 1000,
    page_count INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    crawled_at INTEGER,
    next_crawl_at INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (product_id, url)
  );
  CREATE TABLE fb_web_pages (
    id INTEGER PRIMARY KEY,
    site_id INTEGER NOT NULL REFERENCES fb_web_sites(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES fb_products(id),
    url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    hash TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'done', 'skipped', 'failed')),
    seen_crawl INTEGER NOT NULL,
    error TEXT,
    fetched_at INTEGER,
    UNIQUE (site_id, url)
  );
  CREATE INDEX fb_web_pages_queue ON fb_web_pages(site_id, status, id);`

// Model prices for the AI usage page (phase 5b): US dollars per million tokens, one row per model, for every product.
const AI_PRICES = `CREATE TABLE fb_ai_prices (
    model TEXT PRIMARY KEY,
    input_per_m REAL NOT NULL CHECK(input_per_m >= 0),
    output_per_m REAL NOT NULL CHECK(output_per_m >= 0),
    updated_at INTEGER NOT NULL
  );`

// Semantic search (phase 5c): the switch and the index's state. Vectors live in Vectorize under the chunk's id;
// `fb_chunk_vectors` lists the chunks it holds and `fb_vector_deletes` the vectors still to remove. Both describe the
// index, which is outside the database: they are rowless (a restored database starts with them empty and embeds every
// chunk again). A new chunk, or a vector to delete, puts the `vector_sync` job in `fb_jobs` (due now).
const SEMANTIC = `CREATE TABLE fb_semantic (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    error_at INTEGER,
    synced_at INTEGER
  );
  INSERT INTO fb_semantic (id) VALUES (1);
  CREATE TABLE fb_chunk_vectors (
    chunk_id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL
  );
  CREATE TABLE fb_vector_deletes (
    chunk_id INTEGER PRIMARY KEY
  );
  CREATE TRIGGER fb_chunks_vector_ai AFTER INSERT ON fb_chunks
    WHEN (SELECT enabled FROM fb_semantic) = 1 AND NOT EXISTS (SELECT 1 FROM fb_jobs WHERE kind = 'vector_sync') BEGIN
    INSERT INTO fb_jobs (kind, run_at) VALUES ('vector_sync', 0);
  END;
  CREATE TRIGGER fb_chunks_vector_ad AFTER DELETE ON fb_chunks
    WHEN EXISTS (SELECT 1 FROM fb_chunk_vectors WHERE chunk_id = OLD.id) BEGIN
    DELETE FROM fb_chunk_vectors WHERE chunk_id = OLD.id;
    INSERT OR IGNORE INTO fb_vector_deletes (chunk_id) VALUES (OLD.id);
  END;
  CREATE TRIGGER fb_vector_deletes_ai AFTER INSERT ON fb_vector_deletes
    WHEN NOT EXISTS (SELECT 1 FROM fb_jobs WHERE kind = 'vector_sync') BEGIN
    INSERT INTO fb_jobs (kind, run_at) VALUES ('vector_sync', 0);
  END;`

// Phase 5d: the tokens of each admin's test answer ("Uji asisten"), apart from visitors' turns (fb_agent_runs).
const AI_TESTS = `CREATE TABLE fb_ai_tests (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES fb_products(id) ON DELETE CASCADE,
    model TEXT NOT NULL,
    tokens_in INTEGER NOT NULL,
    tokens_out INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX fb_ai_tests_created ON fb_ai_tests(created_at);`

export const migrations: Migration[] = [
  { name: 'feedback_0001_core', sql: CORE },
  { name: 'feedback_0002_help', sql: HELP },
  { name: 'feedback_0003_inbox', sql: INBOX },
  { name: 'feedback_0004_agent', sql: AGENT },
  { name: 'feedback_0005_web', sql: WEB },
  { name: 'feedback_0006_ai_prices', sql: AI_PRICES },
  { name: 'feedback_0007_semantic', sql: SEMANTIC },
  { name: 'feedback_0008_ai_tests', sql: AI_TESTS },
]
