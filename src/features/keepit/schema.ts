// The plugin's migrations: append only, never edit one a database may have applied. A feature's tables come with the
// feature. Tables are prefixed `kp_`.
import type { Migration } from '@/server/migrations'

export const MIGRATIONS: Migration[] = [
  {
    // `users.email` is what accounts sign in with (ProjectConfig `login: 'email'`).
    name: 'keepit_0001_accounts',
    sql: `ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
  CREATE UNIQUE INDEX keepit_users_email ON users(email);
  CREATE TABLE kp_api_keys (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key_id TEXT NOT NULL UNIQUE,
    hash TEXT NOT NULL CHECK(length(hash) = 64),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
    scopes TEXT NOT NULL CHECK(json_valid(scopes)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT
  );
  CREATE INDEX kp_api_keys_user ON kp_api_keys(user_id, created_at DESC);`,
  },
  {
    // Dates are ISO text in UTC with milliseconds, so text order is time order. `url_key` is the normalized URL, to find
    // a link the user already saved; `url` stays as given.
    name: 'keepit_0002_bookmarks',
    sql: `CREATE TABLE kp_bookmarks (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type IN ('link', 'text', 'asset')),
    title TEXT,
    note TEXT,
    summary TEXT,
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
    favourited INTEGER NOT NULL DEFAULT 0 CHECK(favourited IN (0, 1)),
    source TEXT,
    tagging_status TEXT CHECK(tagging_status IN ('success', 'failure', 'pending')),
    summarization_status TEXT CHECK(summarization_status IN ('success', 'failure', 'pending')),
    embedding_status TEXT CHECK(embedding_status IN ('success', 'failure', 'pending')),
    created_at TEXT NOT NULL,
    modified_at TEXT
  );
  CREATE INDEX kp_bookmarks_user ON kp_bookmarks(user_id, created_at, id);
  CREATE INDEX kp_bookmarks_favourited ON kp_bookmarks(user_id, created_at, id) WHERE favourited = 1;
  CREATE INDEX kp_bookmarks_archived ON kp_bookmarks(user_id, created_at, id) WHERE archived = 1;
  CREATE TABLE kp_links (
    bookmark_id TEXT PRIMARY KEY REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    url_key TEXT NOT NULL,
    title TEXT,
    description TEXT,
    author TEXT,
    publisher TEXT,
    date_published TEXT,
    date_modified TEXT,
    crawl_status TEXT CHECK(crawl_status IN ('success', 'failure', 'pending')),
    crawled_at TEXT
  );
  CREATE INDEX kp_links_url ON kp_links(user_id, url_key);
  CREATE TABLE kp_texts (
    bookmark_id TEXT PRIMARY KEY REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    source_url TEXT
  );`,
  },
  {
    name: 'keepit_0003_tags',
    sql: `CREATE TABLE kp_tags (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) > 0),
    UNIQUE (user_id, name)
  );
  CREATE TABLE kp_bookmark_tags (
    bookmark_id TEXT NOT NULL REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES kp_tags(id) ON DELETE CASCADE,
    attached_by TEXT NOT NULL CHECK(attached_by IN ('ai', 'human')),
    PRIMARY KEY (bookmark_id, tag_id)
  );
  CREATE INDEX kp_bookmark_tags_tag ON kp_bookmark_tags(tag_id, attached_by);`,
  },
  {
    name: 'keepit_0004_lists',
    sql: `CREATE TABLE kp_lists (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES kp_lists(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    icon TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX kp_lists_user ON kp_lists(user_id, created_at);
  CREATE INDEX kp_lists_parent ON kp_lists(parent_id);
  CREATE TABLE kp_list_items (
    list_id TEXT NOT NULL REFERENCES kp_lists(id) ON DELETE CASCADE,
    bookmark_id TEXT NOT NULL REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    PRIMARY KEY (list_id, bookmark_id)
  );
  CREATE INDEX kp_list_items_bookmark ON kp_list_items(bookmark_id);`,
  },
  {
    // `data`: the fields the user changed, as JSON; contract.ts holds the defaults.
    name: 'keepit_0005_user_settings',
    sql: `CREATE TABLE kp_user_settings (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL CHECK(json_valid(data))
  );`,
  },
  {
    // Background work (jobs.ts), one row per kind and subject; `run_at` in milliseconds. Links saved before there was a
    // crawler are queued.
    name: 'keepit_0006_jobs',
    sql: `CREATE TABLE kp_jobs (
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    run_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (kind, ref)
  );
  CREATE INDEX kp_jobs_run_at ON kp_jobs(run_at);
  ALTER TABLE kp_links ADD COLUMN image_url TEXT;
  ALTER TABLE kp_links ADD COLUMN favicon TEXT;
  UPDATE kp_links SET crawl_status = 'pending';
  INSERT INTO kp_jobs (kind, ref, run_at) SELECT 'crawl', bookmark_id, 0 FROM kp_links;
  CREATE TRIGGER kp_links_deleted AFTER DELETE ON kp_links BEGIN
    DELETE FROM kp_jobs WHERE kind = 'crawl' AND ref = OLD.bookmark_id;
  END;`,
  },
  {
    // The bytes are in R2 under `<user_id>/<id>`. The trigger queues their deletion however the row goes: with its
    // bookmark, its account, or on its own.
    name: 'keepit_0007_assets',
    sql: `CREATE TABLE kp_assets (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bookmark_id TEXT REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size > 0),
    file_name TEXT,
    source_url TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX kp_assets_user ON kp_assets(user_id);
  CREATE INDEX kp_assets_bookmark ON kp_assets(bookmark_id);
  CREATE TRIGGER kp_assets_deleted AFTER DELETE ON kp_assets BEGIN
    DELETE FROM kp_jobs WHERE kind = 'orphan' AND ref = OLD.id;
    INSERT OR IGNORE INTO kp_jobs (kind, ref, run_at) VALUES ('delete_object', OLD.user_id || '/' || OLD.id, 0);
  END;`,
  },
  {
    // `kp_search_docs` numbers the bookmarks: an FTS5 row is found by a number, and a bookmark's own rowid may change when
    // a backup is restored. search-index.ts writes both.
    name: 'keepit_0008_search',
    sql: `CREATE TABLE kp_search_docs (
    id INTEGER PRIMARY KEY,
    bookmark_id TEXT NOT NULL UNIQUE REFERENCES kp_bookmarks(id) ON DELETE CASCADE
  );
  CREATE VIRTUAL TABLE kp_search USING fts5(title, tags, url, body, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TRIGGER kp_search_docs_deleted AFTER DELETE ON kp_search_docs BEGIN
    DELETE FROM kp_search WHERE rowid = OLD.id;
  END;
  INSERT INTO kp_search_docs (bookmark_id) SELECT id FROM kp_bookmarks;
  INSERT INTO kp_search (rowid, title, tags, url, body)
    SELECT d.id, concat_ws(' ', b.title, l.title),
      (SELECT group_concat(t.name, ' ') FROM kp_bookmark_tags bt JOIN kp_tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id),
      coalesce(l.url, x.source_url), concat_ws(' ', b.note, b.summary, x.text, l.description, l.author, l.publisher)
    FROM kp_search_docs d JOIN kp_bookmarks b ON b.id = d.bookmark_id
      LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id;`,
  },
  {
    // What the reader view shows, apart from `kp_links`: a list of bookmarks never reads these long rows. `text` is for
    // the search index. Links read before there was a reader view are read again; they keep their status meanwhile.
    name: 'keepit_0009_articles',
    sql: `CREATE TABLE kp_articles (
    bookmark_id TEXT PRIMARY KEY REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    html TEXT NOT NULL,
    text TEXT NOT NULL
  );
  INSERT OR IGNORE INTO kp_jobs (kind, ref, run_at) SELECT 'crawl', bookmark_id, 0 FROM kp_links;`,
  },
  {
    name: 'keepit_0010_reading_progress',
    sql: `CREATE TABLE kp_reading_progress (
    bookmark_id TEXT NOT NULL REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK(position >= 0),
    anchor TEXT,
    percent INTEGER CHECK(percent BETWEEN 0 AND 100),
    modified_at TEXT NOT NULL,
    PRIMARY KEY (bookmark_id, user_id)
  );`,
  },
  {
    // Offsets count characters of the article's text; `prefix` and `suffix` find the place again when that changes.
    name: 'keepit_0011_highlights',
    sql: `CREATE TABLE kp_highlights (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bookmark_id TEXT NOT NULL REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    start_offset INTEGER NOT NULL,
    end_offset INTEGER NOT NULL,
    color TEXT NOT NULL CHECK(color IN ('yellow', 'red', 'green', 'blue')),
    text TEXT,
    prefix TEXT,
    suffix TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX kp_highlights_user ON kp_highlights(user_id, created_at, id);
  CREATE INDEX kp_highlights_bookmark ON kp_highlights(bookmark_id);`,
  },
  {
    // A list with a query is a smart one: it holds what the query finds, and has no rows in `kp_list_items`.
    name: 'keepit_0012_smart_lists',
    sql: 'ALTER TABLE kp_lists ADD COLUMN query TEXT;',
  },
  {
    // Imported links wait to be read (jobs.ts, `import`): they count as read, so that the app does not keep asking, but
    // have no `crawled_at`.
    name: 'keepit_0013_import',
    sql: "CREATE INDEX kp_links_waiting ON kp_links(bookmark_id) WHERE crawl_status = 'success' AND crawled_at IS NULL;",
  },
  {
    // Pages opened in a browser (render.ts): how many each day (UTC), for the admin's limit.
    name: 'keepit_0014_render',
    sql: `CREATE TABLE kp_render_days (
    day TEXT PRIMARY KEY,
    used INTEGER NOT NULL
  );
  DROP TRIGGER kp_links_deleted;
  CREATE TRIGGER kp_links_deleted AFTER DELETE ON kp_links BEGIN
    DELETE FROM kp_jobs WHERE kind IN ('crawl', 'render') AND ref = OLD.bookmark_id;
  END;`,
  },
  {
    // A row in `kp_list_members` is access to the list; an invitation is not, so it is a table of its own. A member can
    // only have added bookmarks of their own, so those leave the list with them.
    name: 'keepit_0015_sharing',
    sql: `CREATE TABLE kp_list_members (
    list_id TEXT NOT NULL REFERENCES kp_lists(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('viewer', 'editor')),
    added_at TEXT NOT NULL,
    PRIMARY KEY (list_id, user_id)
  );
  CREATE INDEX kp_list_members_user ON kp_list_members(user_id);
  CREATE TRIGGER kp_list_members_deleted AFTER DELETE ON kp_list_members BEGIN
    DELETE FROM kp_list_items WHERE list_id = OLD.list_id AND (SELECT user_id FROM kp_bookmarks WHERE id = bookmark_id) = OLD.user_id;
  END;
  CREATE TABLE kp_list_invites (
    id TEXT PRIMARY KEY,
    list_id TEXT NOT NULL REFERENCES kp_lists(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('viewer', 'editor')),
    status TEXT NOT NULL CHECK(status IN ('pending', 'declined')),
    invited_at TEXT NOT NULL,
    UNIQUE (list_id, user_id)
  );
  CREATE INDEX kp_list_invites_user ON kp_list_invites(user_id);`,
  },
  {
    // Tags and summaries by a model (ai.ts). `kp_ai_days`: calls per day (UTC) for the admin's limit, whether Cloudflare
    // refused more, and the last error. The index finds bookmarks the model has not seen.
    name: 'keepit_0016_ai',
    sql: `CREATE TABLE kp_prompts (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    applies_to TEXT NOT NULL CHECK(applies_to IN ('all_tagging', 'text', 'images', 'summary')),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1))
  );
  CREATE INDEX kp_prompts_user ON kp_prompts(user_id);
  CREATE TABLE kp_ai_days (
    day TEXT PRIMARY KEY,
    used INTEGER NOT NULL,
    exhausted INTEGER NOT NULL DEFAULT 0 CHECK(exhausted IN (0, 1)),
    error TEXT
  );
  CREATE INDEX kp_bookmarks_untagged ON kp_bookmarks(created_at) WHERE tagging_status IS NULL AND type <> 'asset';
  CREATE TRIGGER kp_bookmarks_deleted AFTER DELETE ON kp_bookmarks BEGIN
    DELETE FROM kp_jobs WHERE kind = 'ai' AND ref = OLD.id;
  END;`,
  },
  {
    // `kp_asset_texts`: what a file says, a PDF's text or a picture's description; empty when it says nothing.
    // `has_vector`: the Vectorize index may hold one, so it must go with the bookmark. A bookmark from before has none yet.
    name: 'keepit_0017_files_and_vectors',
    sql: `CREATE TABLE kp_asset_texts (
    bookmark_id TEXT PRIMARY KEY REFERENCES kp_bookmarks(id) ON DELETE CASCADE,
    text TEXT NOT NULL
  );
  DROP INDEX kp_bookmarks_untagged;
  CREATE INDEX kp_bookmarks_untagged ON kp_bookmarks(created_at) WHERE tagging_status IS NULL;
  ALTER TABLE kp_bookmarks ADD COLUMN has_vector INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX kp_bookmarks_unembedded ON kp_bookmarks(created_at) WHERE embedding_status IS NOT 'success';
  CREATE TRIGGER kp_bookmarks_vector AFTER DELETE ON kp_bookmarks WHEN OLD.has_vector = 1 BEGIN
    INSERT OR IGNORE INTO kp_jobs (kind, ref, run_at) VALUES ('delete_vector', OLD.id, 0);
  END;`,
  },
]
