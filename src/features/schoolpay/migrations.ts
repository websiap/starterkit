import type { Migration } from '@/server/migrations'

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const DATE = (column: string) => `CHECK(${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`
const REASON = (column: string) => `CHECK(${column} IS NULL OR length(${column}) BETWEEN 1 AND 300)`

// Every table of SPEC section 3 except the guardian portal's (phase 8 appends its own migration).
// Append new migrations; never edit this one once a database has applied it.
export const migrations: Migration[] = [
  {
    name: 'schoolpay_0001_core',
    sql: `CREATE TABLE schoolpay_academic_years (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(name GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9][0-9][0-9]'),
    start_year INTEGER NOT NULL UNIQUE CHECK(start_year BETWEEN 2000 AND 2998),
    active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE UNIQUE INDEX schoolpay_academic_years_one_active ON schoolpay_academic_years(active) WHERE active = 1;
  CREATE TABLE schoolpay_classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_id INTEGER NOT NULL REFERENCES schoolpay_academic_years(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 12),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (year_id, name)
  );
  CREATE TABLE schoolpay_students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nis TEXT NOT NULL UNIQUE CHECK(length(nis) BETWEEN 1 AND 30),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    gender TEXT NOT NULL DEFAULT '' CHECK(gender IN ('', 'L', 'P')),
    guardian_name TEXT NOT NULL DEFAULT '' CHECK(length(guardian_name) <= 120),
    guardian_phone TEXT NOT NULL DEFAULT '' CHECK(length(guardian_phone) <= 20),
    status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif', 'lulus', 'keluar')),
    archived_at TEXT,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX schoolpay_students_name ON schoolpay_students(name);
  CREATE TABLE schoolpay_enrollments (
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    year_id INTEGER NOT NULL REFERENCES schoolpay_academic_years(id),
    class_id INTEGER NOT NULL REFERENCES schoolpay_classes(id),
    PRIMARY KEY (student_id, year_id)
  );
  CREATE INDEX schoolpay_enrollments_class ON schoolpay_enrollments(class_id);
  CREATE TABLE schoolpay_staff (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE schoolpay_methods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
    kind TEXT NOT NULL CHECK(kind IN ('cash', 'transfer', 'savings', 'offset')),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX schoolpay_methods_system ON schoolpay_methods(kind) WHERE kind IN ('savings', 'offset');
  INSERT INTO schoolpay_methods (name, kind, sort) VALUES ('Tunai', 'cash', 0), ('Tabungan', 'savings', 90), ('Pemindahan', 'offset', 99);
  CREATE TABLE schoolpay_payment_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_id INTEGER NOT NULL REFERENCES schoolpay_academic_years(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    kind TEXT NOT NULL CHECK(kind IN ('monthly', 'once')),
    amount INTEGER NOT NULL CHECK(amount >= 0),
    sort INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    copied_from INTEGER REFERENCES schoolpay_payment_types(id),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (year_id, name)
  );
  CREATE TABLE schoolpay_type_grade_tariffs (
    type_id INTEGER NOT NULL REFERENCES schoolpay_payment_types(id) ON DELETE CASCADE,
    grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 12),
    amount INTEGER NOT NULL CHECK(amount >= 0),
    PRIMARY KEY (type_id, grade)
  );
  CREATE TABLE schoolpay_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    type_id INTEGER NOT NULL REFERENCES schoolpay_payment_types(id),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    cancelled_at TEXT,
    cancel_reason TEXT ${REASON('cancel_reason')},
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (student_id, type_id)
  );
  CREATE INDEX schoolpay_invoices_type ON schoolpay_invoices(type_id);
  CREATE TABLE schoolpay_invoice_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES schoolpay_invoices(id),
    month INTEGER CHECK(month IS NULL OR month BETWEEN 1 AND 12),
    base_tariff INTEGER NOT NULL CHECK(base_tariff >= 0),
    tariff INTEGER NOT NULL CHECK(tariff >= 0),
    paid INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX schoolpay_invoice_lines_month ON schoolpay_invoice_lines(invoice_id, coalesce(month, 0));
  CREATE TABLE schoolpay_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK(length(number) BETWEEN 1 AND 60),
    token TEXT NOT NULL UNIQUE CHECK(length(token) = 22),
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    date TEXT NOT NULL ${DATE('date')},
    method_id INTEGER NOT NULL REFERENCES schoolpay_methods(id),
    total INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    voided_at TEXT,
    voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    void_reason TEXT ${REASON('void_reason')},
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX schoolpay_transactions_student ON schoolpay_transactions(student_id, date);
  CREATE INDEX schoolpay_transactions_date ON schoolpay_transactions(date);
  CREATE TABLE schoolpay_transaction_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL REFERENCES schoolpay_transactions(id),
    line_id INTEGER NOT NULL REFERENCES schoolpay_invoice_lines(id),
    amount INTEGER NOT NULL CHECK(amount <> 0),
    UNIQUE (transaction_id, line_id)
  );
  CREATE INDEX schoolpay_transaction_lines_line ON schoolpay_transaction_lines(line_id);
  CREATE TABLE schoolpay_savings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK(length(number) BETWEEN 1 AND 60),
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    date TEXT NOT NULL ${DATE('date')},
    type TEXT NOT NULL CHECK(type IN ('deposit', 'withdrawal')),
    amount INTEGER NOT NULL CHECK(amount > 0),
    method_id INTEGER NOT NULL REFERENCES schoolpay_methods(id),
    transaction_id INTEGER UNIQUE REFERENCES schoolpay_transactions(id),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    voided_at TEXT,
    voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    void_reason TEXT ${REASON('void_reason')},
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX schoolpay_savings_student ON schoolpay_savings(student_id, date, id);
  CREATE TABLE schoolpay_counters (
    scope TEXT NOT NULL CHECK(scope IN ('payment', 'savings')),
    format TEXT NOT NULL,
    period TEXT NOT NULL,
    last INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (scope, format, period)
  );
  CREATE TABLE schoolpay_scholarship_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE schoolpay_scholarships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    type_id INTEGER NOT NULL REFERENCES schoolpay_payment_types(id),
    category_id INTEGER NOT NULL REFERENCES schoolpay_scholarship_categories(id),
    start_month INTEGER NOT NULL CHECK(start_month BETWEEN 1 AND 12),
    end_month INTEGER NOT NULL CHECK(end_month BETWEEN 1 AND 12),
    reduced_tariff INTEGER NOT NULL CHECK(reduced_tariff >= 0),
    basis TEXT NOT NULL DEFAULT '' CHECK(length(basis) <= 200),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX schoolpay_scholarships_student ON schoolpay_scholarships(student_id, type_id);
  CREATE TABLE schoolpay_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (${NOW}),
    user_id INTEGER,
    username TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 60),
    detail TEXT NOT NULL DEFAULT '{}' CHECK(length(detail) <= 4000)
  );
  CREATE TRIGGER schoolpay_audit_no_update BEFORE UPDATE ON schoolpay_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  CREATE TRIGGER schoolpay_audit_no_delete BEFORE DELETE ON schoolpay_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;`,
  },
  {
    // How many times a receipt was printed: a reprint says "Cetak ulang" (SPEC 6.3).
    name: 'schoolpay_0002_printed',
    sql: `ALTER TABLE schoolpay_transactions ADD COLUMN printed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE schoolpay_savings ADD COLUMN printed INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    // The guardian portal (SPEC 9): member accounts linked to students, and manual transfer requests with a proof
    // image in the private bucket, approved into a normal transaction.
    name: 'schoolpay_0003_portal',
    sql: `CREATE TABLE schoolpay_guardians (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    PRIMARY KEY (user_id, student_id)
  );
  CREATE INDEX schoolpay_guardians_student ON schoolpay_guardians(student_id);
  CREATE TABLE schoolpay_payment_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    guardian_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    method_id INTEGER NOT NULL REFERENCES schoolpay_methods(id),
    total INTEGER NOT NULL CHECK(total > 0),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    proof_key TEXT NOT NULL CHECK(length(proof_key) <= 100),
    proof_type TEXT NOT NULL CHECK(proof_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    proof_size INTEGER NOT NULL CHECK(proof_size > 0),
    status TEXT NOT NULL DEFAULT 'menunggu' CHECK(status IN ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    reject_reason TEXT ${REASON('reject_reason')},
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX schoolpay_payment_requests_status ON schoolpay_payment_requests(status, id);
  CREATE INDEX schoolpay_payment_requests_student ON schoolpay_payment_requests(student_id);
  CREATE TABLE schoolpay_payment_request_lines (
    request_id INTEGER NOT NULL REFERENCES schoolpay_payment_requests(id),
    line_id INTEGER NOT NULL REFERENCES schoolpay_invoice_lines(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    PRIMARY KEY (request_id, line_id)
  );
  ALTER TABLE schoolpay_transactions ADD COLUMN request_id INTEGER REFERENCES schoolpay_payment_requests(id);
  CREATE UNIQUE INDEX schoolpay_transactions_request ON schoolpay_transactions(request_id) WHERE request_id IS NOT NULL;`,
  },
  {
    // Onboarding, sample data and reset (SPEC 13.4). A school that already has a year has finished onboarding; one that
    // already has a payment does not get the remaining-steps card back.
    name: 'schoolpay_0004_onboarding',
    sql: `CREATE TABLE schoolpay_state (
    key TEXT PRIMARY KEY CHECK(key IN ('onboarding', 'demo', 'demo_started_at', 'setup_hidden')),
    value TEXT NOT NULL CHECK(length(value) <= 40)
  );
  INSERT INTO schoolpay_state (key, value) SELECT 'onboarding', 'done' WHERE EXISTS (SELECT 1 FROM schoolpay_academic_years);
  INSERT INTO schoolpay_state (key, value) SELECT 'setup_hidden', '1' WHERE EXISTS (SELECT 1 FROM schoolpay_transactions);`,
  },
  {
    // Scholarships on one-time types (SPEC 7): no months, so `start_month` and `end_month` become nullable (both or
    // neither). SQLite cannot drop NOT NULL, so the table is rebuilt; nothing references it.
    name: 'schoolpay_0005_scholarship_once',
    sql: `CREATE TABLE schoolpay_scholarships_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES schoolpay_students(id),
    type_id INTEGER NOT NULL REFERENCES schoolpay_payment_types(id),
    category_id INTEGER NOT NULL REFERENCES schoolpay_scholarship_categories(id),
    start_month INTEGER CHECK(start_month BETWEEN 1 AND 12),
    end_month INTEGER CHECK(end_month BETWEEN 1 AND 12),
    reduced_tariff INTEGER NOT NULL CHECK(reduced_tariff >= 0),
    basis TEXT NOT NULL DEFAULT '' CHECK(length(basis) <= 200),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK((start_month IS NULL) = (end_month IS NULL))
  );
  INSERT INTO schoolpay_scholarships_new (id, student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note, created_at)
    SELECT id, student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note, created_at FROM schoolpay_scholarships;
  DROP TABLE schoolpay_scholarships;
  ALTER TABLE schoolpay_scholarships_new RENAME TO schoolpay_scholarships;
  CREATE INDEX schoolpay_scholarships_student ON schoolpay_scholarships(student_id, type_id);`,
  },
]
