import type { Migration } from '@/server/migrations'

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

// A saved setting, or null (`settings.value` is JSON). For 0004 and 0005: a migration never reads the live declaration.
const saved = (key: string) => `(SELECT CASE WHEN json_valid(value) THEN json_extract(value, '$') END FROM settings WHERE key = '${key}')`
// The business time zone as a SQLite date modifier: SQLite knows no IANA names, so the zones around Indonesia are listed.
const LOCAL = `(SELECT CASE WHEN zone IN ('Asia/Makassar', 'Asia/Ujung_Pandang', 'Asia/Singapore', 'Asia/Kuala_Lumpur') THEN '+8 hours'
    WHEN zone = 'Asia/Jayapura' THEN '+9 hours' ELSE '+7 hours' END FROM (SELECT ${saved('bimbel.timezone')} AS zone))`
const MONTHS = `'["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"]'`
const SPP = `'{"interval":1,"periods":null,"dueDay":31,"prorate":false}'`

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
  {
    // Programs, enrollments, invoices and payments, and the move of v0.2.1's data into them (SPEC 6.18; migrations.test.ts).
    // Tariffs, bills and receipts stay as they are, unread, until phase B drops them. Bills, receipts, students and
    // tariffs keep their ids in the new tables, which is what ties the rows together below.
    name: 'bimbel_0004_programs',
    sql: `CREATE TABLE bimbel_programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER REFERENCES bimbel_branches(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE bimbel_fee_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    program_id INTEGER NOT NULL REFERENCES bimbel_programs(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
    plan_type TEXT NOT NULL CHECK(plan_type IN ('one_time', 'recurring', 'installment', 'credit', 'usage')),
    params TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(params)),
    required INTEGER NOT NULL DEFAULT 1 CHECK(required IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_fee_items_program ON bimbel_fee_items(program_id, sort);
  CREATE TABLE bimbel_fee_prices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fee_item_id INTEGER NOT NULL REFERENCES bimbel_fee_items(id),
    grade_min INTEGER NOT NULL CHECK(grade_min BETWEEN 0 AND 12),
    grade_max INTEGER NOT NULL CHECK(grade_max BETWEEN 0 AND 12),
    amount INTEGER NOT NULL CHECK(amount >= 0),
    valid_from TEXT NOT NULL CHECK(valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-01'),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK(grade_min <= grade_max)
  );
  CREATE INDEX bimbel_fee_prices_item ON bimbel_fee_prices(fee_item_id, valid_from);
  CREATE TABLE bimbel_enrollments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    program_id INTEGER NOT NULL REFERENCES bimbel_programs(id),
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    start_on TEXT NOT NULL CHECK(start_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    end_on TEXT CHECK(end_on IS NULL OR end_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif', 'selesai', 'berhenti')),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE UNIQUE INDEX bimbel_enrollments_active ON bimbel_enrollments(student_id, program_id) WHERE status = 'aktif';
  CREATE INDEX bimbel_enrollments_student ON bimbel_enrollments(student_id);
  CREATE TABLE bimbel_enrollment_fees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    enrollment_id INTEGER NOT NULL REFERENCES bimbel_enrollments(id),
    fee_item_id INTEGER NOT NULL REFERENCES bimbel_fee_items(id),
    amount INTEGER CHECK(amount IS NULL OR amount >= 0),
    next_amount INTEGER CHECK(next_amount IS NULL OR next_amount >= 0),
    next_from TEXT CHECK(next_from IS NULL OR next_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
    plan_type TEXT NOT NULL CHECK(plan_type IN ('one_time', 'recurring', 'installment', 'credit', 'usage')),
    params TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(params)),
    waived INTEGER NOT NULL DEFAULT 0 CHECK(waived IN (0, 1)),
    UNIQUE (enrollment_id, fee_item_id),
    CHECK((next_amount IS NULL) = (next_from IS NULL))
  );
  CREATE INDEX bimbel_enrollment_fees_unpriced ON bimbel_enrollment_fees(enrollment_id) WHERE amount IS NULL;
  CREATE TABLE bimbel_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    issued_on TEXT NOT NULL CHECK(issued_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    due_on TEXT NOT NULL CHECK(due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    total INTEGER NOT NULL CHECK(total >= 0),
    paid INTEGER NOT NULL DEFAULT 0 CHECK(paid >= 0),
    owed INTEGER NOT NULL CHECK(owed >= 0),
    voided_at TEXT,
    void_reason TEXT CHECK(void_reason IS NULL OR length(void_reason) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK(paid + owed <= total),
    CHECK(voided_at IS NULL OR owed = 0)
  );
  CREATE INDEX bimbel_invoices_branch ON bimbel_invoices(branch_id, due_on);
  CREATE INDEX bimbel_invoices_student ON bimbel_invoices(student_id, due_on);
  CREATE INDEX bimbel_invoices_open ON bimbel_invoices(due_on) WHERE owed > 0;
  CREATE TABLE bimbel_invoice_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES bimbel_invoices(id),
    enrollment_fee_id INTEGER REFERENCES bimbel_enrollment_fees(id),
    period_key TEXT CHECK(period_key IS NULL OR length(period_key) BETWEEN 1 AND 20),
    category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
    description TEXT NOT NULL CHECK(length(description) BETWEEN 1 AND 200),
    qty INTEGER NOT NULL DEFAULT 1 CHECK(qty >= 1),
    unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
    discount INTEGER NOT NULL DEFAULT 0 CHECK(discount >= 0),
    amount INTEGER NOT NULL CHECK(amount >= 0),
    holds_period INTEGER NOT NULL DEFAULT 1 CHECK(holds_period IN (0, 1)),
    CHECK(amount = qty * unit_price - discount),
    CHECK((enrollment_fee_id IS NULL) = (period_key IS NULL))
  );
  CREATE INDEX bimbel_invoice_lines_invoice ON bimbel_invoice_lines(invoice_id);
  CREATE UNIQUE INDEX bimbel_invoice_lines_period ON bimbel_invoice_lines(enrollment_fee_id, period_key) WHERE holds_period = 1;
  CREATE TABLE bimbel_invoice_counters (
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    year INTEGER NOT NULL,
    last INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (branch_id, year)
  );
  CREATE TABLE bimbel_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    number TEXT UNIQUE,
    token TEXT UNIQUE CHECK(token IS NULL OR length(token) = 22),
    payer_name TEXT NOT NULL DEFAULT '' CHECK(length(payer_name) <= 100),
    paid_on TEXT NOT NULL CHECK(paid_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    method TEXT NOT NULL CHECK(method IN ('tunai', 'transfer')),
    amount INTEGER NOT NULL CHECK(amount > 0),
    status TEXT NOT NULL DEFAULT 'diterima' CHECK(status IN ('diterima', 'menunggu', 'ditolak')),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT,
    voided_at TEXT,
    void_reason TEXT CHECK(void_reason IS NULL OR length(void_reason) <= 300),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK((status = 'diterima') = (number IS NOT NULL)),
    CHECK((number IS NULL) = (token IS NULL))
  );
  CREATE INDEX bimbel_payments_student ON bimbel_payments(student_id);
  CREATE TABLE bimbel_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    line_id INTEGER NOT NULL REFERENCES bimbel_invoice_lines(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    payment_id INTEGER REFERENCES bimbel_payments(id),
    voided_at TEXT
  );
  CREATE INDEX bimbel_allocations_line ON bimbel_allocations(line_id);
  CREATE INDEX bimbel_allocations_payment ON bimbel_allocations(payment_id);

  INSERT INTO bimbel_programs (id, name) VALUES (1, 'Reguler');
  INSERT INTO bimbel_fee_items (id, program_id, name, category, plan_type, params, sort) VALUES
    (1, 1, 'SPP', 'SPP', 'recurring', ${SPP}, 1), (2, 1, 'Pendaftaran', 'Pendaftaran', 'one_time', '{}', 0);
  INSERT INTO bimbel_fee_prices (id, fee_item_id, grade_min, grade_max, amount, valid_from, created_at)
    SELECT id, 1, grade_min, grade_max, amount, valid_from, created_at FROM bimbel_tariffs;
  INSERT INTO bimbel_fee_prices (fee_item_id, grade_min, grade_max, amount, valid_from)
    VALUES (2, 0, 12, coalesce(${saved('bimbel.registrationFee')}, 100000), '2000-01-01');

  INSERT INTO bimbel_enrollments (id, student_id, program_id, branch_id, start_on, status)
    SELECT id, id, 1, branch_id, registered_on, CASE status WHEN 'keluar' THEN 'berhenti' ELSE 'aktif' END FROM bimbel_students;
  INSERT INTO bimbel_enrollment_fees (id, enrollment_id, fee_item_id, plan_type, params, amount)
    SELECT id, id, 1, 'recurring', ${SPP},
      (SELECT t.amount FROM bimbel_tariffs t WHERE t.grade_min <= s.grade AND t.grade_max >= s.grade AND t.valid_from <= s.next_month
        ORDER BY t.valid_from DESC, t.id DESC LIMIT 1)
    FROM (SELECT st.id, st.grade, max(strftime('%Y-%m-01', 'now', ${LOCAL}),
      coalesce((SELECT max(date(printf('%04d-%02d-01', b.year, b.month), '+1 month')) FROM bimbel_bills b WHERE b.student_id = st.id), '')) AS next_month
      FROM bimbel_students st) s;

  INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, paid, owed, voided_at, void_reason, created_at)
    SELECT b.id, printf('INV/%s/%s/%06d', br.code, substr(b.issued_on, 1, 4), row_number() OVER (PARTITION BY b.branch_id, substr(b.issued_on, 1, 4) ORDER BY b.id)),
      b.branch_id, b.student_id, b.issued_on, date(printf('%04d-%02d-01', b.year, b.month), '+1 month', '-1 day'), b.amount, b.paid,
      CASE b.status WHEN 'batal' THEN 0 ELSE b.amount - b.paid END, CASE b.status WHEN 'batal' THEN b.created_at END, b.cancel_reason, b.created_at
    FROM (SELECT *, date(created_at, ${LOCAL}) AS issued_on FROM bimbel_bills) b JOIN bimbel_branches br ON br.id = b.branch_id;
  INSERT INTO bimbel_invoice_counters (branch_id, year, last)
    SELECT branch_id, CAST(substr(issued_on, 1, 4) AS INTEGER), count(*) FROM bimbel_invoices GROUP BY 1, 2;
  INSERT INTO bimbel_invoice_lines (id, invoice_id, enrollment_fee_id, period_key, category, description, unit_price, amount)
    SELECT id, id, student_id, printf('%04d-%02d', year, month), 'SPP', printf('SPP %s %d', json_extract(${MONTHS}, printf('$[%d]', month - 1)), year), amount, amount
    FROM bimbel_bills;
  INSERT INTO bimbel_payments (id, branch_id, student_id, number, token, payer_name, paid_on, method, amount, recorded_by, sent_at, voided_at, void_reason, created_at)
    SELECT r.id, r.branch_id, b.student_id, r.number, r.token, r.payer_name, r.paid_on, r.method, r.amount, r.recorded_by, r.sent_at, r.voided_at, r.void_reason, r.created_at
    FROM bimbel_receipts r JOIN bimbel_bills b ON b.id = r.bill_id;
  INSERT INTO bimbel_allocations (id, line_id, amount, payment_id, voided_at) SELECT id, bill_id, amount, id, voided_at FROM bimbel_receipts;

  CREATE TABLE bimbel_cash_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    type TEXT NOT NULL CHECK(type IN ('masuk', 'keluar')),
    category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
    amount INTEGER NOT NULL CHECK(amount > 0),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual', 'pembayaran', 'pengembalian', 'pendaftaran')),
    source_id INTEGER,
    voided_at TEXT,
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  INSERT INTO bimbel_cash_new (id, branch_id, date, type, category, amount, note, source, source_id, voided_at, recorded_by, created_at)
    SELECT id, branch_id, date, type, category, amount, note, CASE source WHEN 'spp' THEN 'pembayaran' ELSE source END, source_id, voided_at, recorded_by, created_at FROM bimbel_cash;
  DROP TABLE bimbel_cash;
  ALTER TABLE bimbel_cash_new RENAME TO bimbel_cash;
  CREATE INDEX bimbel_cash_branch ON bimbel_cash(branch_id, date);
  CREATE INDEX bimbel_cash_source ON bimbel_cash(source, source_id);`,
  },
  {
    // Discounts, leave, the balance with credit notes, and transfer requests (SPEC 3, 6.9 to 6.13). Nothing here changes an
    // amount. The tables of v0.2.1 go: 0004 copied them and nothing has read them since.
    name: 'bimbel_0005_balance',
    sql: `CREATE TABLE bimbel_discounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
    kind TEXT NOT NULL CHECK(kind IN ('percent', 'fixed')),
    value INTEGER NOT NULL CHECK(value > 0 AND (kind = 'fixed' OR value <= 100)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE TABLE bimbel_enrollment_fee_discounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    enrollment_fee_id INTEGER NOT NULL REFERENCES bimbel_enrollment_fees(id),
    discount_id INTEGER NOT NULL REFERENCES bimbel_discounts(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    kind TEXT NOT NULL CHECK(kind IN ('percent', 'fixed')),
    value INTEGER NOT NULL CHECK(value > 0 AND (kind = 'fixed' OR value <= 100)),
    valid_from TEXT NOT NULL CHECK(valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
    valid_to TEXT CHECK(valid_to IS NULL OR (valid_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND valid_to >= valid_from)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_enrollment_fee_discounts_fee ON bimbel_enrollment_fee_discounts(enrollment_fee_id);
  CREATE INDEX bimbel_enrollment_fee_discounts_discount ON bimbel_enrollment_fee_discounts(discount_id);
  CREATE TABLE bimbel_enrollment_pauses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    enrollment_id INTEGER NOT NULL REFERENCES bimbel_enrollments(id),
    from_on TEXT NOT NULL CHECK(from_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    to_on TEXT CHECK(to_on IS NULL OR (to_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND to_on >= from_on)),
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX bimbel_enrollment_pauses_enrollment ON bimbel_enrollment_pauses(enrollment_id);
  CREATE UNIQUE INDEX bimbel_enrollment_pauses_open ON bimbel_enrollment_pauses(enrollment_id) WHERE to_on IS NULL;
  CREATE TABLE bimbel_credit_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    line_id INTEGER NOT NULL REFERENCES bimbel_invoice_lines(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    to_balance INTEGER NOT NULL DEFAULT 0 CHECK(to_balance BETWEEN 0 AND amount),
    reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at TEXT NOT NULL DEFAULT (${NOW}),
    voided_at TEXT,
    void_reason TEXT CHECK(void_reason IS NULL OR length(void_reason) <= 300)
  );
  CREATE INDEX bimbel_credit_notes_line ON bimbel_credit_notes(line_id);
  CREATE TABLE bimbel_balance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    delta INTEGER NOT NULL CHECK(delta <> 0),
    kind TEXT NOT NULL CHECK(kind IN ('lebih', 'nota', 'pakai', 'kembali', 'batal')),
    payment_id INTEGER REFERENCES bimbel_payments(id),
    credit_note_id INTEGER REFERENCES bimbel_credit_notes(id),
    undoes INTEGER UNIQUE REFERENCES bimbel_balance(id),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 400),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK((kind = 'batal') = (undoes IS NOT NULL)),
    CHECK(kind = 'batal' OR (delta > 0) = (kind IN ('lebih', 'nota'))),
    CHECK(kind <> 'lebih' OR payment_id IS NOT NULL),
    CHECK(kind <> 'nota' OR credit_note_id IS NOT NULL)
  );
  CREATE INDEX bimbel_balance_student ON bimbel_balance(student_id);
  CREATE INDEX bimbel_balance_payment ON bimbel_balance(payment_id) WHERE payment_id IS NOT NULL;
  CREATE INDEX bimbel_balance_credit_note ON bimbel_balance(credit_note_id) WHERE credit_note_id IS NOT NULL;
  CREATE TRIGGER bimbel_balance_no_update BEFORE UPDATE OF id, student_id, branch_id, delta, kind, payment_id, credit_note_id, undoes, note, at ON bimbel_balance
    BEGIN SELECT RAISE(ABORT, 'the balance ledger is append-only'); END;
  CREATE TRIGGER bimbel_balance_no_delete BEFORE DELETE ON bimbel_balance BEGIN SELECT RAISE(ABORT, 'the balance ledger is append-only'); END;
  CREATE TABLE bimbel_transfer_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    student_id INTEGER NOT NULL REFERENCES bimbel_students(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    code INTEGER CHECK(code IS NULL OR code BETWEEN 1 AND 999),
    payable INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'terbuka' CHECK(status IN ('terbuka', 'terpakai', 'batal', 'kedaluwarsa')),
    sent_on TEXT NOT NULL CHECK(sent_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    expires_on TEXT NOT NULL CHECK(expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    CHECK(payable = amount + coalesce(code, 0))
  );
  CREATE INDEX bimbel_transfer_requests_student ON bimbel_transfer_requests(student_id);
  CREATE UNIQUE INDEX bimbel_transfer_requests_payable ON bimbel_transfer_requests(payable) WHERE status = 'terbuka' AND code IS NOT NULL;
  CREATE TABLE bimbel_transfer_request_invoices (
    request_id INTEGER NOT NULL REFERENCES bimbel_transfer_requests(id),
    invoice_id INTEGER NOT NULL REFERENCES bimbel_invoices(id),
    amount INTEGER NOT NULL CHECK(amount > 0),
    PRIMARY KEY (request_id, invoice_id)
  );
  CREATE INDEX bimbel_transfer_request_invoices_invoice ON bimbel_transfer_request_invoices(invoice_id);

  ALTER TABLE bimbel_invoices ADD COLUMN late_of INTEGER REFERENCES bimbel_invoices(id);
  CREATE UNIQUE INDEX bimbel_invoices_late_of ON bimbel_invoices(late_of) WHERE late_of IS NOT NULL;
  ALTER TABLE bimbel_payments ADD COLUMN plan TEXT CHECK(plan IS NULL OR json_valid(plan));
  ALTER TABLE bimbel_payments ADD COLUMN request_id INTEGER REFERENCES bimbel_transfer_requests(id);
  ALTER TABLE bimbel_payments ADD COLUMN verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE bimbel_payments ADD COLUMN verified_at TEXT;
  ALTER TABLE bimbel_payments ADD COLUMN reject_reason TEXT CHECK(reject_reason IS NULL OR length(reject_reason) <= 300);
  CREATE INDEX bimbel_payments_waiting ON bimbel_payments(branch_id) WHERE status = 'menunggu';
  CREATE INDEX bimbel_payments_request ON bimbel_payments(request_id) WHERE request_id IS NOT NULL;
  ALTER TABLE bimbel_allocations ADD COLUMN balance_id INTEGER REFERENCES bimbel_balance(id) CHECK((payment_id IS NULL) <> (balance_id IS NULL));
  CREATE INDEX bimbel_allocations_balance ON bimbel_allocations(balance_id) WHERE balance_id IS NOT NULL;

  -- Students on leave were skipped by status; now a leave says which periods are. It starts after the last period billed
  -- (at the latest this month), so no month since then bills them, also when it is generated later.
  INSERT INTO bimbel_enrollment_pauses (enrollment_id, from_on)
    SELECT e.id, max(e.start_on, min(strftime('%Y-%m-01', 'now', ${LOCAL}), coalesce((SELECT min(b.next_on) FROM (
        SELECT max(date(l.period_key || '-01', '+' || json_extract(f.params, '$.interval') || ' months')) AS next_on
        FROM bimbel_enrollment_fees f JOIN bimbel_invoice_lines l ON l.enrollment_fee_id = f.id AND l.holds_period = 1
        WHERE f.enrollment_id = e.id AND f.plan_type = 'recurring' GROUP BY f.id) b), e.start_on)))
    FROM bimbel_enrollments e JOIN bimbel_students s ON s.id = e.student_id WHERE s.status = 'cuti' AND e.status = 'aktif';

  DROP TABLE bimbel_receipts;
  DROP TABLE bimbel_bills;
  DROP TABLE bimbel_tariffs;`,
  },
  {
    // Student attendance and session packages (SPEC 3, 6.14 to 6.16). Only new tables and two columns: no row of v0.4.0
    // changes. A lot is what a settled package line gives; `free`, and `lot_id` and `owed` on a lesson, are worked out by one
    // function (packages.ts) and kept so that a list of students reads indexes and not their whole history.
    name: 'bimbel_0006_student_attendance',
    sql: `ALTER TABLE bimbel_invoice_lines ADD COLUMN sessions INTEGER CHECK(sessions IS NULL OR (sessions > 0 AND enrollment_fee_id IS NOT NULL));
  ALTER TABLE bimbel_credit_notes ADD COLUMN sessions INTEGER NOT NULL DEFAULT 0 CHECK(sessions >= 0);
  CREATE TABLE bimbel_session_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    line_id INTEGER NOT NULL UNIQUE REFERENCES bimbel_invoice_lines(id),
    enrollment_id INTEGER NOT NULL REFERENCES bimbel_enrollments(id),
    granted_on TEXT NOT NULL CHECK(granted_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    expires_on TEXT CHECK(expires_on IS NULL OR (expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND expires_on >= granted_on)),
    free INTEGER NOT NULL CHECK(free >= 0)
  );
  CREATE INDEX bimbel_session_lots_enrollment ON bimbel_session_lots(enrollment_id);
  CREATE INDEX bimbel_session_lots_free ON bimbel_session_lots(enrollment_id, expires_on) WHERE free > 0;
  CREATE TABLE bimbel_student_attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    branch_id INTEGER NOT NULL REFERENCES bimbel_branches(id),
    enrollment_id INTEGER NOT NULL REFERENCES bimbel_enrollments(id),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    start_min INTEGER NOT NULL CHECK(start_min BETWEEN 0 AND 1439),
    status TEXT NOT NULL CHECK(status IN ('hadir', 'izin', 'alpa')),
    teacher_id INTEGER REFERENCES bimbel_teachers(id),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 200),
    lot_id INTEGER REFERENCES bimbel_session_lots(id),
    owed INTEGER NOT NULL DEFAULT 0 CHECK(owed IN (0, 1)),
    billed_line_id INTEGER REFERENCES bimbel_invoice_lines(id),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (enrollment_id, date, start_min),
    CHECK(owed = 0 OR lot_id IS NULL)
  );
  CREATE INDEX bimbel_student_attendance_branch ON bimbel_student_attendance(branch_id, date);
  CREATE INDEX bimbel_student_attendance_unbilled ON bimbel_student_attendance(enrollment_id, date) WHERE billed_line_id IS NULL;
  CREATE INDEX bimbel_student_attendance_owed ON bimbel_student_attendance(enrollment_id) WHERE owed = 1;
  CREATE INDEX bimbel_student_attendance_lot ON bimbel_student_attendance(lot_id) WHERE lot_id IS NOT NULL;
  CREATE INDEX bimbel_student_attendance_billed ON bimbel_student_attendance(billed_line_id) WHERE billed_line_id IS NOT NULL;`,
  },
]
