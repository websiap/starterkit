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
  {
    // The retained person or organization behind a login (DESIGN §2). Deleting the login keeps the party.
    name: 'donations_0002_parties',
    sql: `CREATE TABLE donations_parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'person' CHECK(kind IN ('person', 'organization')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    salutation TEXT NOT NULL DEFAULT '' CHECK(length(salutation) <= 20),
    whatsapp TEXT CHECK(whatsapp IS NULL OR (whatsapp NOT GLOB '*[^0-9]*' AND length(whatsapp) BETWEEN 8 AND 15)),
    whatsapp_verified_at INTEGER,
    email TEXT NOT NULL DEFAULT '' CHECK(length(email) <= 254),
    bio TEXT NOT NULL DEFAULT '' CHECK(length(bio) <= 1000),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 500),
    bank_name TEXT NOT NULL DEFAULT '' CHECK(length(bank_name) <= 60),
    bank_account TEXT NOT NULL DEFAULT '' CHECK(length(bank_account) <= 40),
    bank_holder TEXT NOT NULL DEFAULT '' CHECK(length(bank_holder) <= 120),
    bank_changed_at INTEGER,
    consent_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_parties_whatsapp ON donations_parties(whatsapp);`,
  },
  {
    // CS: a member given operational access (DESIGN §2). Never an admin; goes with the login.
    name: 'donations_0003_staff',
    sql: `CREATE TABLE donations_staff (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    can_mark_paid INTEGER NOT NULL DEFAULT 0 CHECK(can_mark_paid IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;`,
  },
]
