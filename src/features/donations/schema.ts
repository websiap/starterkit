// The plugin's migrations, in order. Append only: never edit, rename or reorder one a database may have applied
// (AGENTS.md). Times the job core compares with `Date.now()` are integer milliseconds.

export const migrations = [
  {
    name: 'donations_0001_jobs',
    sql: `CREATE TABLE donations_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    dedupe_key TEXT NOT NULL UNIQUE,
    effect TEXT NOT NULL CHECK(effect IN ('internal', 'destructive', 'external')),
    repeatable INTEGER NOT NULL CHECK(repeatable IN (0, 1)),
    entity TEXT,
    entity_version INTEGER,
    payload TEXT NOT NULL DEFAULT '{}',
    state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending', 'leased', 'succeeded', 'failed', 'unknown', 'cancelled')),
    due_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL,
    lease_token TEXT,
    lease_until INTEGER,
    last_error TEXT,
    provider_ref TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX donations_jobs_due ON donations_jobs(state, due_at);
  CREATE INDEX donations_jobs_lease ON donations_jobs(lease_until) WHERE state = 'leased';

  CREATE TABLE donations_dispatch (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    paused INTEGER NOT NULL CHECK(paused IN (0, 1)),
    changed_at INTEGER,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  INSERT INTO donations_dispatch (id, paused) VALUES (1, 0);`,
  },
]
