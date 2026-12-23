// The plugin's migrations. Append only: never edit, rename, or reorder one a database may have applied.
// References to `users` have no ON DELETE CASCADE where history must stay, so such an account can only be disabled (SPEC 2).
export const migrations = [
  {
    name: 'bukuwarga_0001_houses',
    sql: `CREATE TABLE bukuwarga_staff (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('ketua', 'bendahara', 'sekretaris', 'pengawas'))
  );
  CREATE TABLE bukuwarga_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    user_id INTEGER NOT NULL REFERENCES users(id),
    area TEXT NOT NULL CHECK(area IN ('dues', 'cash', 'proofs', 'letters', 'codes', 'general')),
    action TEXT NOT NULL,
    subject TEXT NOT NULL,
    before TEXT NOT NULL DEFAULT '',
    after TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE bukuwarga_houses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(number) BETWEEN 1 AND 20),
    sort_key TEXT NOT NULL,
    rt TEXT NOT NULL DEFAULT '',
    head_name TEXT NOT NULL CHECK(length(head_name) BETWEEN 1 AND 100),
    phone TEXT NOT NULL DEFAULT '',
    billed_from TEXT NOT NULL CHECK(length(billed_from) = 7),
    code TEXT NOT NULL UNIQUE CHECK(length(code) = 6),
    billed_at TEXT,
    archived_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE bukuwarga_house_statuses (
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id) ON DELETE CASCADE,
    from_month TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('dihuni', 'kosong')),
    PRIMARY KEY (house_id, from_month)
  ) WITHOUT ROWID;
  CREATE TABLE bukuwarga_residents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    relation TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX bukuwarga_residents_house ON bukuwarga_residents(house_id);
  CREATE TABLE bukuwarga_house_sessions (
    token_hash TEXT PRIMARY KEY,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX bukuwarga_house_sessions_house ON bukuwarga_house_sessions(house_id);`,
  },
]
