export type Migration = { name: string; sql: string }
type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Append only. Never rename or edit an entry once any database has applied it.
// Starter migrations use a numeric prefix (0001_*); downstream branches and projects use their own prefix (cms_0001_*).
export const migrations: Migration[] = [
  {
    name: '0001_auth',
    sql: `CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE CHECK(length(username) BETWEEN 3 AND 40 AND username NOT GLOB '*[^a-z0-9_-]*'),
    password_hash TEXT NOT NULL CHECK(length(password_hash) BETWEEN 1 AND 255),
    role TEXT NOT NULL CHECK(role IN ('admin', 'member')),
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
  );
  CREATE TABLE auth_sessions (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
  CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
  CREATE TABLE auth_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL CHECK(attempts > 0),
    reset_at INTEGER NOT NULL
  );
  CREATE INDEX auth_attempts_expiry ON auth_attempts(reset_at);`,
  },
  {
    name: '0002_notes',
    sql: `CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX notes_user ON notes(user_id, updated_at DESC);`,
  },
  {
    // SQLite cannot add a column with a non-constant default, so existing accounts are backfilled with the migration time
    // and new accounts get their value from the INSERT statements in features/auth/server.ts.
    name: '0003_users_created_at',
    sql: `ALTER TABLE users ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
  UPDATE users SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
  },
  {
    // One row per saved key. `value` is JSON. A missing row means the default from the declaration.
    name: '0004_settings',
    sql: `CREATE TABLE settings (
    key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 3 AND 100),
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );`,
  },
  {
    // Attendance use case: master data. Shift times are HH:MM in the app timezone (the setting attendance.timezone).
    // Baseline reset 2026-11-09: this migration used to create and seed its own `settings (key, value)` table. Settings now live in
    // the starter's 0004_settings (docs/settings), with defaults in features/attendance/settings.ts. A database that applied the
    // old version must be deleted: `rm -rf .wrangler/state/v3/do/absensi-AbsensiDb`. Nothing had been deployed.
    name: 'absensi_0001_master_data',
    sql: `CREATE TABLE shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    start_time TEXT NOT NULL CHECK(start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    end_time TEXT NOT NULL CHECK(end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 255),
    latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
    longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180),
    radius_m INTEGER NOT NULL CHECK(radius_m BETWEEN 10 AND 5000),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 255),
    position TEXT NOT NULL DEFAULT '' CHECK(length(position) <= 100),
    phone TEXT NOT NULL DEFAULT '' CHECK(length(phone) <= 20),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 1000),
    joined_on TEXT CHECK(joined_on IS NULL OR joined_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    shift_id INTEGER REFERENCES shifts(id) ON DELETE RESTRICT,
    base_salary INTEGER CHECK(base_salary IS NULL OR base_salary >= 0),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX employees_shift ON employees(shift_id);
  CREATE TABLE employee_locations (
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    PRIMARY KEY (employee_id, location_id)
  ) WITHOUT ROWID;
  CREATE INDEX employee_locations_location ON employee_locations(location_id);`,
  },
  {
    // One row per employee per local date. Times are UTC ISO strings; `date` is the local date in the setting attendance.timezone.
    name: 'absensi_0002_attendance',
    sql: `CREATE TABLE attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    check_in_at TEXT NOT NULL,
    check_in_lat REAL NOT NULL CHECK(check_in_lat BETWEEN -90 AND 90),
    check_in_lng REAL NOT NULL CHECK(check_in_lng BETWEEN -180 AND 180),
    late INTEGER NOT NULL CHECK(late IN (0, 1)),
    check_out_at TEXT,
    check_out_lat REAL CHECK(check_out_lat IS NULL OR check_out_lat BETWEEN -90 AND 90),
    check_out_lng REAL CHECK(check_out_lng IS NULL OR check_out_lng BETWEEN -180 AND 180),
    UNIQUE (user_id, date)
  );
  CREATE INDEX attendance_date ON attendance(date);
  CREATE INDEX attendance_open ON attendance(user_id, check_in_at) WHERE check_out_at IS NULL;`,
  },
  {
    // R2 object keys of the selfies. Null for rows without a photo (admin corrections, later).
    name: 'absensi_0003_attendance_photos',
    sql: `ALTER TABLE attendance ADD COLUMN check_in_photo TEXT;
  ALTER TABLE attendance ADD COLUMN check_out_photo TEXT;`,
  },
  {
    // Leave requests (decided once by an admin) and optional work reports (one photo + note per kind per attendance row).
    name: 'absensi_0004_leave_and_reports',
    sql: `CREATE TABLE leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type IN ('annual', 'sick', 'special')),
    start_date TEXT NOT NULL CHECK(start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    end_date TEXT NOT NULL CHECK(end_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 1000),
    attachment TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(end_date >= start_date)
  );
  CREATE INDEX leave_requests_user ON leave_requests(user_id, start_date);
  CREATE INDEX leave_requests_status ON leave_requests(status, created_at);
  CREATE TABLE work_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('start', 'end')),
    photo TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (attendance_id, kind)
  );`,
  },
  {
    // Admin corrections. A corrected row has no GPS fix or selfie, so the coordinates must become nullable, and SQLite cannot
    // relax a NOT NULL in place: `attendance` is rebuilt. `work_reports` points at it with ON DELETE CASCADE, so it is copied
    // aside and rebuilt too; dropping the parent first would silently delete every report.
    name: 'absensi_0005_corrections',
    sql: `CREATE TABLE work_reports_old AS SELECT * FROM work_reports;
  DROP TABLE work_reports;
  CREATE TABLE attendance_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    check_in_at TEXT NOT NULL,
    check_in_lat REAL CHECK(check_in_lat IS NULL OR check_in_lat BETWEEN -90 AND 90),
    check_in_lng REAL CHECK(check_in_lng IS NULL OR check_in_lng BETWEEN -180 AND 180),
    check_in_photo TEXT,
    late INTEGER NOT NULL CHECK(late IN (0, 1)),
    check_out_at TEXT,
    check_out_lat REAL CHECK(check_out_lat IS NULL OR check_out_lat BETWEEN -90 AND 90),
    check_out_lng REAL CHECK(check_out_lng IS NULL OR check_out_lng BETWEEN -180 AND 180),
    check_out_photo TEXT,
    corrected_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    corrected_at TEXT,
    UNIQUE (user_id, date)
  );
  INSERT INTO attendance_new (id, user_id, date, location_id, check_in_at, check_in_lat, check_in_lng, check_in_photo, late, check_out_at, check_out_lat, check_out_lng, check_out_photo)
    SELECT id, user_id, date, location_id, check_in_at, check_in_lat, check_in_lng, check_in_photo, late, check_out_at, check_out_lat, check_out_lng, check_out_photo FROM attendance;
  DROP TABLE attendance;
  ALTER TABLE attendance_new RENAME TO attendance;
  CREATE INDEX attendance_date ON attendance(date);
  CREATE INDEX attendance_open ON attendance(user_id, check_in_at) WHERE check_out_at IS NULL;
  CREATE TABLE work_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('start', 'end')),
    photo TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (attendance_id, kind)
  );
  INSERT INTO work_reports (id, attendance_id, kind, photo, note, created_at) SELECT id, attendance_id, kind, photo, note, created_at FROM work_reports_old;
  DROP TABLE work_reports_old;
  CREATE TABLE attendance_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 500),
    before_in TEXT,
    before_out TEXT,
    after_in TEXT NOT NULL,
    after_out TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX attendance_audit_row ON attendance_audit(attendance_id);`,
  },
  {
    // Face verification. The descriptor is the 128 numbers the browser computes from a face (not an image). It lives in its own
    // table so no list or detail query can pick it up by accident, and it is deleted with the account.
    // `check_*_face` is the distance of each punch to the enrolled face (null when no verification was asked for).
    name: 'absensi_0006_face',
    sql: `CREATE TABLE face_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    descriptor TEXT NOT NULL CHECK(json_valid(descriptor) AND json_array_length(descriptor) = 128),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  ALTER TABLE attendance ADD COLUMN check_in_face REAL;
  ALTER TABLE attendance ADD COLUMN check_out_face REAL;`,
  },
  {
    // The starter's example feature (notes) is not part of this app. 0002_notes stays in the list because databases have applied it
    // (the list is append-only); this drops what it created. Any notes in an existing database are lost.
    name: 'absensi_0007_drop_notes',
    sql: `DROP TABLE notes;`,
  },
  {
    // Holidays, per-row work-time minutes, and incidental overtime.
    // `late_min`, `early_min`, and `overtime_min` are stored when a row is written (check-out, correction, import), so a later
    // change of the employee's shift or of the holiday list does not rewrite history. Rows from before this migration have zeros.
    // `incidental_work` is the old app's "lembur insidental": one session per employee per local date, with its own selfies and fixes.
    name: 'absensi_0008_holidays_overtime',
    sql: `CREATE TABLE holidays (
    date TEXT PRIMARY KEY CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100)
  ) WITHOUT ROWID;
  ALTER TABLE attendance ADD COLUMN late_min INTEGER NOT NULL DEFAULT 0 CHECK(late_min >= 0);
  ALTER TABLE attendance ADD COLUMN early_min INTEGER NOT NULL DEFAULT 0 CHECK(early_min >= 0);
  ALTER TABLE attendance ADD COLUMN overtime_min INTEGER NOT NULL DEFAULT 0 CHECK(overtime_min >= 0);
  CREATE TABLE incidental_work (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    instruction TEXT NOT NULL DEFAULT '' CHECK(length(instruction) <= 500),
    detail TEXT NOT NULL DEFAULT '' CHECK(length(detail) <= 500),
    start_at TEXT,
    start_lat REAL CHECK(start_lat IS NULL OR start_lat BETWEEN -90 AND 90),
    start_lng REAL CHECK(start_lng IS NULL OR start_lng BETWEEN -180 AND 180),
    start_photo TEXT,
    start_face REAL,
    end_at TEXT,
    end_lat REAL CHECK(end_lat IS NULL OR end_lat BETWEEN -90 AND 90),
    end_lng REAL CHECK(end_lng IS NULL OR end_lng BETWEEN -180 AND 180),
    end_photo TEXT,
    end_face REAL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (user_id, date)
  );
  CREATE INDEX incidental_work_date ON incidental_work(date);`,
  },
]

/**
 * Applies every migration whose name is not recorded in `_migrations`, in list order, inside one
 * transaction. Throws if the database records a migration this Worker does not know (older Worker).
 */
export function applyMigrations(storage: Storage, list: Migration[] = migrations) {
  const sql = storage.sql
  if (sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_meta'").toArray().length) {
    throw new Error('Database uses the old counter-based migrations. Delete local state (.wrangler/state) and restart.')
  }
  sql.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied = new Set(sql.exec<{ name: string }>('SELECT name FROM _migrations').toArray().map(row => row.name))
  const unknown = [...applied].filter(name => !list.some(migration => migration.name === name))
  if (unknown.length) throw new Error(`Database has migrations this Worker does not know: ${unknown.join(', ')}.`)
  const pending = list.filter(migration => !applied.has(migration.name))
  if (!pending.length) return
  storage.transactionSync(() => {
    for (const migration of pending) {
      sql.exec(migration.sql)
      sql.exec("INSERT INTO _migrations (name, applied_at) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))", migration.name)
    }
  })
}
