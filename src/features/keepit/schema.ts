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
]
