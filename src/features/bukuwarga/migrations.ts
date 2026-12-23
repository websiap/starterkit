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
  {
    name: 'bukuwarga_0002_money',
    sql: `CREATE TABLE bukuwarga_dues_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
    kind TEXT NOT NULL CHECK(kind IN ('monthly', 'once')),
    start_month TEXT NOT NULL,
    end_month TEXT,
    due_date TEXT CHECK((kind = 'once') = (due_date IS NOT NULL)),
    archived_at TEXT
  );
  CREATE TABLE bukuwarga_dues_rates (
    type_id INTEGER NOT NULL REFERENCES bukuwarga_dues_types(id) ON DELETE CASCADE,
    from_month TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount >= 0),
    vacant_amount INTEGER NOT NULL CHECK(vacant_amount >= 0),
    PRIMARY KEY (type_id, from_month)
  ) WITHOUT ROWID;
  CREATE TABLE bukuwarga_exemptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id) ON DELETE CASCADE,
    type_id INTEGER NOT NULL REFERENCES bukuwarga_dues_types(id) ON DELETE CASCADE,
    from_month TEXT NOT NULL,
    to_month TEXT CHECK(to_month IS NULL OR to_month >= from_month),
    amount INTEGER NOT NULL CHECK(amount >= 0),
    reason TEXT NOT NULL
  );
  CREATE INDEX bukuwarga_exemptions_house ON bukuwarga_exemptions(house_id, type_id);
  CREATE TABLE bukuwarga_opening_arrears (
    house_id INTEGER PRIMARY KEY REFERENCES bukuwarga_houses(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount > 0),
    note TEXT NOT NULL DEFAULT ''
  );
  -- What a house has paid, as JSON {"<type>:<month>": [paid, owed]}: rewritten from its payment lines in every write that
  -- changes them, so the arrears of all houses are read from the houses alone.
  ALTER TABLE bukuwarga_houses ADD COLUMN paid TEXT NOT NULL DEFAULT '{}';
  CREATE TABLE bukuwarga_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id),
    date TEXT NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('tunai', 'transfer')),
    total INTEGER NOT NULL CHECK(total > 0),
    note TEXT NOT NULL DEFAULT '',
    proof_id INTEGER,
    transfer_date TEXT,
    recorded_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    voided_at TEXT,
    voided_by INTEGER REFERENCES users(id),
    void_reason TEXT
  );
  CREATE INDEX bukuwarga_payments_house ON bukuwarga_payments(house_id);
  CREATE TABLE bukuwarga_payment_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_id INTEGER NOT NULL REFERENCES bukuwarga_payments(id),
    type_id INTEGER REFERENCES bukuwarga_dues_types(id),
    month TEXT,
    amount INTEGER NOT NULL CHECK(amount > 0),
    owed INTEGER NOT NULL
  );
  CREATE INDEX bukuwarga_payment_lines_payment ON bukuwarga_payment_lines(payment_id);
  CREATE TABLE bukuwarga_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE,
    direction TEXT NOT NULL CHECK(direction IN ('in', 'out')),
    fixed INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    UNIQUE (name, direction)
  );
  INSERT INTO bukuwarga_categories (id, name, direction, fixed) VALUES (1, 'Iuran', 'in', 1), (2, 'Saldo awal', 'in', 1),
    (3, 'Donasi', 'in', 0), (4, 'Pemasukan lain', 'in', 0), (5, 'Kebersihan', 'out', 0), (6, 'Keamanan', 'out', 0),
    (7, 'Perbaikan', 'out', 0), (8, 'Sosial', 'out', 0), (9, 'Pengeluaran lain', 'out', 0);
  CREATE TABLE bukuwarga_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    direction TEXT NOT NULL CHECK(direction IN ('in', 'out')),
    category_id INTEGER NOT NULL REFERENCES bukuwarga_categories(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    method TEXT NOT NULL CHECK(method IN ('tunai', 'transfer')),
    note TEXT NOT NULL DEFAULT '',
    file_id INTEGER,
    payment_id INTEGER UNIQUE REFERENCES bukuwarga_payments(id),
    recorded_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    voided_at TEXT,
    voided_by INTEGER REFERENCES users(id),
    void_reason TEXT
  );
  CREATE INDEX bukuwarga_entries_date ON bukuwarga_entries(date, id);
  CREATE UNIQUE INDEX bukuwarga_entries_opening ON bukuwarga_entries(category_id) WHERE category_id = 2 AND voided_at IS NULL;
  -- The cash book's totals per month and category (voided entries left out), changed in the same write as the entry: a
  -- balance or a report reads a few rows instead of every entry.
  CREATE TABLE bukuwarga_cash_months (
    month TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES bukuwarga_categories(id),
    total INTEGER NOT NULL,
    PRIMARY KEY (month, category_id)
  ) WITHOUT ROWID;
  CREATE TABLE bukuwarga_closings (
    month TEXT PRIMARY KEY,
    balance INTEGER NOT NULL,
    houses_paid INTEGER NOT NULL,
    houses_charged INTEGER NOT NULL,
    closed_by INTEGER NOT NULL REFERENCES users(id),
    closed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE bukuwarga_counters (
    scope TEXT NOT NULL,
    period TEXT NOT NULL,
    last INTEGER NOT NULL,
    PRIMARY KEY (scope, period)
  ) WITHOUT ROWID;`,
  },
  {
    name: 'bukuwarga_0003_payments_by_date',
    sql: 'CREATE INDEX bukuwarga_payments_date ON bukuwarga_payments(date, id);',
  },
  {
    name: 'bukuwarga_0004_link',
    sql: `CREATE TABLE bukuwarga_link (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    token TEXT NOT NULL,
    show_cash INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO bukuwarga_link (id, token) VALUES (1, lower(hex(randomblob(16))));
  -- Wrong house codes, per address and for the link as a whole.
  CREATE TABLE bukuwarga_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  ) WITHOUT ROWID;`,
  },
  {
    name: 'bukuwarga_0005_proofs',
    // The bytes are in the PRIVATE_FILES bucket under `key`.
    sql: `CREATE TABLE bukuwarga_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL CHECK(purpose IN ('proof', 'entry', 'signature')),
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE bukuwarga_proofs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id),
    lines TEXT NOT NULL,
    total INTEGER NOT NULL CHECK(total > 0),
    transfer_date TEXT NOT NULL,
    file_id INTEGER NOT NULL REFERENCES bukuwarga_files(id),
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'menunggu' CHECK(status IN ('menunggu', 'disetujui', 'ditolak')),
    reason TEXT NOT NULL DEFAULT '',
    payment_id INTEGER REFERENCES bukuwarga_payments(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    decided_by INTEGER REFERENCES users(id),
    decided_at TEXT
  );
  CREATE INDEX bukuwarga_proofs_house ON bukuwarga_proofs(house_id);
  CREATE INDEX bukuwarga_proofs_status ON bukuwarga_proofs(status, id);`,
  },
  {
    name: 'bukuwarga_0006_news',
    sql: `CREATE TABLE bukuwarga_announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0, 1)),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE bukuwarga_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    person TEXT NOT NULL DEFAULT '',
    repeat TEXT NOT NULL DEFAULT 'none' CHECK(repeat IN ('none', 'weekly', 'monthly')),
    until TEXT
  );`,
  },
  {
    name: 'bukuwarga_0007_letters_ronda',
    // An approved letter keeps the letterhead, name, and signature it was approved with.
    sql: `CREATE TABLE bukuwarga_letters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id),
    resident_name TEXT NOT NULL,
    purpose TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'diajukan' CHECK(status IN ('diajukan', 'disetujui', 'ditolak')),
    reason TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    decided_by INTEGER REFERENCES users(id),
    date TEXT,
    letterhead TEXT,
    signed_name TEXT,
    signature_id INTEGER REFERENCES bukuwarga_files(id)
  );
  CREATE INDEX bukuwarga_letters_house ON bukuwarga_letters(house_id);
  CREATE INDEX bukuwarga_letters_status ON bukuwarga_letters(status, id);
  CREATE TABLE bukuwarga_signature (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    file_id INTEGER NOT NULL REFERENCES bukuwarga_files(id)
  );
  CREATE TABLE bukuwarga_ronda_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    removed_at TEXT
  );
  CREATE TABLE bukuwarga_ronda_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES bukuwarga_ronda_groups(id),
    house_id INTEGER NOT NULL REFERENCES bukuwarga_houses(id),
    person_name TEXT NOT NULL,
    removed_at TEXT
  );
  CREATE INDEX bukuwarga_ronda_members_group ON bukuwarga_ronda_members(group_id);
  CREATE INDEX bukuwarga_ronda_members_house ON bukuwarga_ronda_members(house_id);
  CREATE TABLE bukuwarga_ronda_attendance (
    date TEXT NOT NULL,
    member_id INTEGER NOT NULL REFERENCES bukuwarga_ronda_members(id),
    status TEXT NOT NULL CHECK(status IN ('hadir', 'izin', 'alpa')),
    note TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (date, member_id)
  ) WITHOUT ROWID;`,
  },
  {
    name: 'bukuwarga_0008_setup',
    // First-run steps the admin skipped (SPEC 10).
    sql: `CREATE TABLE bukuwarga_setup (step TEXT PRIMARY KEY) WITHOUT ROWID;`,
  },
  {
    name: 'bukuwarga_0009_letter_paper',
    // The house and community as they were at approval, as JSON. Empty for a letter approved before this: those read the current ones.
    sql: `ALTER TABLE bukuwarga_letters ADD COLUMN paper TEXT;`,
  },
]
