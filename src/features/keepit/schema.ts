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
]
