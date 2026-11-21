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
  {
    // Files in R2 (DESIGN §6) and personal identity verification, required before a fundraiser's payout (DESIGN §2,
    // user decision 2026-11-22: no organization verification). A replaced document stays as an
    // asset (`detached`): retention and deletion come with the operational backup work (phase 10).
    name: 'donations_0004_assets_verification',
    sql: `CREATE TABLE donations_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket TEXT NOT NULL CHECK(bucket IN ('public', 'private')),
    object_key TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL,
    content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    size INTEGER NOT NULL CHECK(size > 0),
    sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
    state TEXT NOT NULL CHECK(state IN ('attached', 'detached')),
    party_id INTEGER REFERENCES donations_parties(id),
    uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_id INTEGER NOT NULL UNIQUE REFERENCES donations_parties(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'review', 'verified', 'rejected', 'banned')),
    details TEXT NOT NULL DEFAULT '{}',
    reason TEXT NOT NULL DEFAULT '',
    submitted_at INTEGER,
    decided_at INTEGER,
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_verifications_status ON donations_verifications(status, submitted_at);

  CREATE TABLE donations_verification_documents (
    verification_id INTEGER NOT NULL REFERENCES donations_verifications(id),
    slot TEXT NOT NULL,
    asset_id INTEGER NOT NULL REFERENCES donations_assets(id),
    PRIMARY KEY (verification_id, slot)
  ) STRICT;

  CREATE TABLE donations_verification_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    verification_id INTEGER NOT NULL REFERENCES donations_verifications(id),
    at INTEGER NOT NULL,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX donations_verification_log_by ON donations_verification_log(verification_id, at);`,
  },
]
