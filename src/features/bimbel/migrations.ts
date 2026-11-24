import type { Migration } from '@/server/migrations'

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

// Every table of SPEC section 3 at once: the schema is known. Append new migrations; never edit this one.
export const migrations: Migration[] = [
  {
    name: 'bimbel_0001_core',
    sql: `CREATE TABLE bimbel_branches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 2 AND 12 AND code NOT GLOB '*[^A-Z0-9]*'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 300),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    qr_secret TEXT NOT NULL CHECK(length(qr_secret) = 64),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE bimbel_staff (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_staff_branch ON bimbel_staff(branch_id);
  CREATE TABLE bimbel_teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    phone TEXT NOT NULL DEFAULT '' CHECK(length(phone) <= 20),
    employee_no TEXT UNIQUE COLLATE NOCASE CHECK(employee_no IS NULL OR length(employee_no) BETWEEN 1 AND 40),
    birth_date TEXT CHECK(birth_date IS NULL OR birth_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 300),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE bimbel_teacher_levels (
    teacher_id INTEGER NOT NULL REFERENCES bimbel_teachers(id) ON DELETE CASCADE,
    level TEXT NOT NULL CHECK(level IN ('TK', 'SD', 'SMP', 'SMA')),
    PRIMARY KEY (teacher_id, level)
  );
  CREATE TABLE bimbel_teacher_branches (
    teacher_id INTEGER NOT NULL REFERENCES bimbel_teachers(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    PRIMARY KEY (teacher_id, branch_id)
  );
  CREATE INDEX bimbel_teacher_branches_branch ON bimbel_teacher_branches(branch_id);
  CREATE TABLE bimbel_students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    birth_place TEXT NOT NULL DEFAULT '' CHECK(length(birth_place) <= 100),
    birth_date TEXT NOT NULL CHECK(birth_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 300),
    parent_name TEXT NOT NULL CHECK(length(parent_name) BETWEEN 1 AND 100),
    parent_phone TEXT NOT NULL CHECK(length(parent_phone) BETWEEN 9 AND 15),
    grade INTEGER NOT NULL CHECK(grade BETWEEN 0 AND 12),
    teacher_id INTEGER REFERENCES bimbel_teachers(id),
    status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif', 'cuti', 'keluar')),
    archived_at TEXT,
    registered_on TEXT NOT NULL CHECK(registered_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_students_branch ON bimbel_students(branch_id, archived_at, status);
  CREATE INDEX bimbel_students_teacher ON bimbel_students(teacher_id);
  CREATE TABLE bimbel_promotions (
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    school_year TEXT NOT NULL CHECK(school_year GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9][0-9][0-9]'),
    done_at TEXT NOT NULL DEFAULT (${NOW}),
    promoted INTEGER NOT NULL DEFAULT 0,
    graduated INTEGER NOT NULL DEFAULT 0,
    unassigned INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (branch_id, school_year)
  );
  CREATE TABLE bimbel_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    teacher_id INTEGER NOT NULL REFERENCES bimbel_teachers(id),
    student_id INTEGER REFERENCES bimbel_students(id),
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
    start_min INTEGER NOT NULL CHECK(start_min BETWEEN 0 AND 1439),
    end_min INTEGER NOT NULL CHECK(end_min BETWEEN 1 AND 1440),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK(start_min < end_min)
  );
  CREATE INDEX bimbel_sessions_teacher ON bimbel_sessions(teacher_id, weekday);
  CREATE INDEX bimbel_sessions_student ON bimbel_sessions(student_id, weekday);
  CREATE INDEX bimbel_sessions_branch ON bimbel_sessions(branch_id, weekday);
  CREATE TABLE bimbel_attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES bimbel_teachers(id),
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    check_in_at TEXT,
    check_out_at TEXT,
    status TEXT NOT NULL DEFAULT 'hadir' CHECK(status IN ('hadir', 'izin', 'sakit', 'alpa')),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    method TEXT NOT NULL CHECK(method IN ('qr', 'manual')),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (teacher_id, date)
  );
  CREATE INDEX bimbel_attendance_branch ON bimbel_attendance(branch_id, date);
  CREATE TABLE bimbel_tariffs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL CHECK(level IN ('TK', 'SD', 'SMP', 'SMA')),
    grade_min INTEGER NOT NULL CHECK(grade_min BETWEEN 0 AND 12),
    grade_max INTEGER NOT NULL CHECK(grade_max BETWEEN 0 AND 12),
    amount INTEGER NOT NULL CHECK(amount > 0),
    valid_from TEXT NOT NULL CHECK(valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-01'),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK(grade_min <= grade_max)
  );
  CREATE INDEX bimbel_tariffs_level ON bimbel_tariffs(level, valid_from);
  CREATE TABLE bimbel_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 2999),
    month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
    amount INTEGER NOT NULL CHECK(amount > 0),
    paid INTEGER NOT NULL DEFAULT 0,
    tariff_id INTEGER REFERENCES bimbel_tariffs(id),
    status TEXT NOT NULL DEFAULT 'belum_bayar' CHECK(status IN ('belum_bayar', 'sebagian', 'lunas', 'batal')),
    cancel_reason TEXT CHECK(cancel_reason IS NULL OR length(cancel_reason) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (student_id, year, month),
    CHECK(paid >= 0 AND paid <= amount)
  );
  CREATE INDEX bimbel_bills_branch ON bimbel_bills(branch_id, year, month);
  CREATE TABLE bimbel_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL REFERENCES bimbel_bills(id),
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    number TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE CHECK(length(token) = 22),
    payer_name TEXT NOT NULL DEFAULT '' CHECK(length(payer_name) <= 100),
    paid_on TEXT NOT NULL CHECK(paid_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    method TEXT NOT NULL CHECK(method IN ('tunai', 'transfer')),
    amount INTEGER NOT NULL CHECK(amount > 0),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT,
    voided_at TEXT,
    void_reason TEXT CHECK(void_reason IS NULL OR length(void_reason) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_receipts_bill ON bimbel_receipts(bill_id);
  CREATE TABLE bimbel_receipt_counters (
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    last INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (branch_id, year, month)
  );
  CREATE TABLE bimbel_cash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    type TEXT NOT NULL CHECK(type IN ('masuk', 'keluar')),
    category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
    amount INTEGER NOT NULL CHECK(amount > 0),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual', 'spp', 'pendaftaran')),
    source_id INTEGER,
    voided_at TEXT,
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_cash_branch ON bimbel_cash(branch_id, date);
  CREATE INDEX bimbel_cash_source ON bimbel_cash(source, source_id);
  CREATE TABLE bimbel_kiosks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    last_seen_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX bimbel_kiosks_branch ON bimbel_kiosks(branch_id);
  CREATE TABLE bimbel_kiosk_pairings (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    code TEXT NOT NULL UNIQUE CHECK(length(code) = 8),
    agent TEXT NOT NULL DEFAULT '' CHECK(length(agent) <= 120),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE bimbel_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (${NOW}),
    user_id INTEGER,
    username TEXT NOT NULL DEFAULT '',
    branch_id INTEGER REFERENCES bimbel_branches(id),
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 60),
    detail TEXT NOT NULL DEFAULT '{}' CHECK(length(detail) <= 4000)
  );
  CREATE INDEX bimbel_audit_at ON bimbel_audit(id DESC);
  CREATE TRIGGER bimbel_audit_no_update BEFORE UPDATE ON bimbel_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  CREATE TRIGGER bimbel_audit_no_delete BEFORE DELETE ON bimbel_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;`,
  },
  {
    // Remembers which months were generated for all branches (by hand or by the alarm), so the alarm knows
    // whether this month's run is still due. A run for one branch is recorded with its branch id.
    name: 'bimbel_0002_billing_runs',
    sql: `CREATE TABLE bimbel_billing_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    branch_id INTEGER REFERENCES bimbel_branches(id),
    source TEXT NOT NULL CHECK(source IN ('manual', 'auto')),
    created INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_billing_runs_month ON bimbel_billing_runs(year, month);`,
  },
  {
    // The admin picks which students are promoted, so a branch can run the promotion more than once in a school year.
    // What stays once per school year is each student: this table says who already moved up.
    name: 'bimbel_0003_student_promotions',
    sql: `CREATE TABLE bimbel_student_promotions (
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    school_year TEXT NOT NULL CHECK(school_year GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9][0-9][0-9]'),
    graduated INTEGER NOT NULL DEFAULT 0 CHECK(graduated IN (0, 1)),
    at TEXT NOT NULL DEFAULT (${NOW}),
    PRIMARY KEY (student_id, school_year)
  );`,
  },
]
