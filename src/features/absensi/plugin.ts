// Absensi: employees, shifts, locations, holidays, attendance with location and selfie, face matching, leave,
// overtime, reports and corrections, and the one-time import from the old app. The code of each part lives in its own
// folder (src/features/attendance, reports, ...); this plugin declares its tables, Db methods, routes, pages, and tests.
import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import * as shifts from '@/features/shifts/server'
import type { ShiftInput } from '@/features/shifts/contract'
import * as holidays from '@/features/holidays/server'
import type { Holiday } from '@/features/holidays/contract'
import * as legacy from '@/features/legacy/server'
import * as locations from '@/features/locations/server'
import type { LocationInput } from '@/features/locations/contract'
import * as employees from '@/features/employees/server'
import * as attendance from '@/features/attendance/server'
import type { PhotoKind, Position, ReportKind } from '@/features/attendance/contract'
import * as face from '@/features/face/server'
import { emptyPhotoTrash } from '@/features/files/server'
import * as trash from '@/features/files/trash'
import * as leave from '@/features/leave/server'
import * as overtime from '@/features/overtime/server'
import type { OvertimeCorrection, OvertimePhotoKind, OvertimeStart } from '@/features/overtime/contract'
import * as reports from '@/features/reports/server'
import { monthRecap } from '@/features/reports/recap'
import * as corrections from '@/features/reports/corrections'
import { applyRecompute, previewRecompute } from '@/features/reports/recompute'
import type { CorrectionFields, NewCorrection } from '@/features/reports/contract'
import * as review from '@/features/review/server'
import type { Outside, ProblemDecision, ProblemInput, RequestDecision } from '@/features/review/contract'
import type { LeaveInput } from '@/features/leave/contract'

const plugin = definePlugin({
  name: 'absensi',
  // absensi_0007_drop_notes drops the table 0002_notes (the notes plugin) creates.
  after: ['auth', 'notes'],
  migrations: [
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
    {
      // `shift_start` and `shift_end` are the hours a row was recorded under, so a correction after a shift change does not recompute
      // it with today's shift. Older rows keep null (they use the current shift): filling them would write every row at once, and
      // the Free plan allows 100,000 rows written a day.
      // `photo_trash` queues the R2 keys of photos that lost their row; see features/files/trash.ts.
      name: 'absensi_0009_recorded_shift_and_photo_trash',
      sql: `ALTER TABLE attendance ADD COLUMN shift_start TEXT;
  ALTER TABLE attendance ADD COLUMN shift_end TEXT;
  CREATE TABLE photo_trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL
  );
  CREATE TRIGGER attendance_photos_deleted AFTER DELETE ON attendance BEGIN
    INSERT INTO photo_trash (key) SELECT OLD.check_in_photo WHERE OLD.check_in_photo IS NOT NULL;
    INSERT INTO photo_trash (key) SELECT OLD.check_out_photo WHERE OLD.check_out_photo IS NOT NULL;
  END;
  CREATE TRIGGER attendance_check_out_photo_dropped AFTER UPDATE OF check_out_photo ON attendance WHEN OLD.check_out_photo IS NOT NULL AND NEW.check_out_photo IS NOT OLD.check_out_photo BEGIN
    INSERT INTO photo_trash (key) VALUES (OLD.check_out_photo);
  END;
  CREATE TRIGGER work_reports_photo_deleted AFTER DELETE ON work_reports BEGIN
    INSERT INTO photo_trash (key) VALUES (OLD.photo);
  END;
  CREATE TRIGGER leave_requests_attachment_deleted AFTER DELETE ON leave_requests WHEN OLD.attachment IS NOT NULL BEGIN
    INSERT INTO photo_trash (key) VALUES (OLD.attachment);
  END;
  CREATE TRIGGER incidental_work_photos_deleted AFTER DELETE ON incidental_work BEGIN
    INSERT INTO photo_trash (key) SELECT OLD.start_photo WHERE OLD.start_photo IS NOT NULL;
    INSERT INTO photo_trash (key) SELECT OLD.end_photo WHERE OLD.end_photo IS NOT NULL;
  END;`,
    },
    {
      // The days of the week a shift works (shifts/work-days.ts). Until now every shift worked Monday to Saturday, which stays the default.
      // `work_day_history` holds the days that applied to an employee up to and including `until`, before a change,
      // and the shift they came from (no foreign key: that shift may be deleted). See shifts/rules.ts.
      name: 'absensi_0010_work_days',
      sql: `ALTER TABLE shifts ADD COLUMN work_days TEXT NOT NULL DEFAULT '123456' CHECK(length(work_days) BETWEEN 1 AND 7 AND work_days NOT GLOB '*[^0-6]*');
  CREATE TABLE work_day_history (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    until TEXT NOT NULL CHECK(until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    work_days TEXT NOT NULL CHECK(length(work_days) BETWEEN 1 AND 7 AND work_days NOT GLOB '*[^0-6]*'),
    shift_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, until)
  ) WITHOUT ROWID;`,
    },
    {
      // `shift_hours_history`: the hours an employee worked up to and including `until`, before they moved to another shift, for rows
      // an admin adds afterwards (shifts/rules.ts).
      // `attendance_deletions`: what an admin deleted (only rows an admin had added), because `attendance_audit` goes with its row.
      // `incidental_work_audit`: like `attendance_audit`, for the times of incidental overtime.
      name: 'absensi_0011_admin_repairs',
      sql: `CREATE TABLE shift_hours_history (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    until TEXT NOT NULL CHECK(until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    start_time TEXT NOT NULL CHECK(start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    end_time TEXT NOT NULL CHECK(end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    PRIMARY KEY (user_id, until)
  ) WITHOUT ROWID;
  CREATE TABLE attendance_deletions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    check_in_at TEXT NOT NULL,
    check_out_at TEXT,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX attendance_deletions_date ON attendance_deletions(date);
  CREATE TABLE incidental_work_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incidental_id INTEGER NOT NULL REFERENCES incidental_work(id) ON DELETE CASCADE,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 500),
    before_start TEXT,
    before_end TEXT,
    after_start TEXT NOT NULL,
    after_end TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX incidental_work_audit_row ON incidental_work_audit(incidental_id);`,
    },
    {
      // Exceptions (features/review). `punch_requests`: punches made outside every radius, which an admin approves before they become
      // attendance or overtime. `opens_id` is the waiting check-in (or start of overtime) a check-out was sent after; `attendance_id`
      // and `incidental_id` the row a punch closes, or became part of. `photo` is null once the photo moved to that row.
      // `problem_reports`: what an employee could not do or forgot, for an admin to correct. `at` is when they say it happened.
      // The indexes with a WHERE keep the count on every admin page to the rows that still wait.
      name: 'absensi_0012_exceptions',
      sql: `CREATE TABLE punch_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('check-in', 'check-out', 'overtime-start', 'overtime-finish')),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    at TEXT NOT NULL,
    latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
    longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180),
    accuracy REAL,
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    distance_m INTEGER NOT NULL CHECK(distance_m >= 0),
    reason TEXT CHECK(reason IS NULL OR reason IN ('duty', 'gps', 'other')),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    photo TEXT,
    face REAL,
    shift_start TEXT,
    shift_end TEXT,
    instruction TEXT NOT NULL DEFAULT '' CHECK(length(instruction) <= 500),
    detail TEXT NOT NULL DEFAULT '' CHECK(length(detail) <= 500),
    opens_id INTEGER REFERENCES punch_requests(id) ON DELETE CASCADE,
    attendance_id INTEGER REFERENCES attendance(id) ON DELETE CASCADE,
    incidental_id INTEGER REFERENCES incidental_work(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    decision_note TEXT NOT NULL DEFAULT '' CHECK(length(decision_note) <= 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE UNIQUE INDEX punch_requests_one_waiting ON punch_requests(user_id, kind, date) WHERE status = 'pending';
  CREATE INDEX punch_requests_waiting ON punch_requests(id) WHERE status = 'pending' AND opens_id IS NULL;
  CREATE INDEX punch_requests_user ON punch_requests(user_id, at);
  CREATE INDEX punch_requests_decided ON punch_requests(decided_at);
  CREATE UNIQUE INDEX punch_requests_opens ON punch_requests(opens_id);
  CREATE INDEX punch_requests_attendance ON punch_requests(attendance_id);
  CREATE INDEX punch_requests_incidental ON punch_requests(incidental_id);
  CREATE TRIGGER punch_requests_photo_deleted AFTER DELETE ON punch_requests WHEN OLD.photo IS NOT NULL BEGIN
    INSERT INTO photo_trash (key) VALUES (OLD.photo);
  END;
  CREATE TABLE problem_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    problem TEXT NOT NULL CHECK(problem IN ('location', 'camera', 'face', 'forgot-in', 'forgot-out', 'other')),
    date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    at TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    message TEXT NOT NULL DEFAULT '' CHECK(length(message) <= 300),
    attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 9999),
    first_at TEXT,
    last_at TEXT,
    device TEXT NOT NULL DEFAULT '' CHECK(length(device) <= 100),
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'dismissed')),
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    decision_note TEXT NOT NULL DEFAULT '' CHECK(length(decision_note) <= 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX problem_reports_user ON problem_reports(user_id, id);
  CREATE INDEX problem_reports_open ON problem_reports(id) WHERE status = 'open';
  CREATE INDEX incidental_work_open ON incidental_work(date) WHERE end_at IS NULL;`,
    },
  ],
  rpc: {
    absensiListShifts: read(({ sql }, search: string) => shifts.listShifts(sql, search)),
    absensiSaveShift: write(({ storage }, input: ShiftInput, id?: number) => shifts.saveShift(storage, input, id, new Date())),
    absensiCreateShiftSet: write(({ storage }, inputs: ShiftInput[]) => shifts.createShiftSet(storage, inputs)),
    absensiDeleteShift: write(({ sql }, id: number) => shifts.deleteShift(sql, id)),
    /** The import from the old app and the demo data (scripts/deliver.mjs). A deployed Worker has no route to it. */
    absensiImportLegacy: write(({ storage }, batch: unknown) => legacy.importBatch(storage, batch)),
    absensiListHolidays: read(({ sql }, search: string) => holidays.listHolidays(sql, search)),
    absensiCreateHoliday: write(({ sql }, input: Holiday) => holidays.createHoliday(sql, input)),
    absensiRenameHoliday: write(({ sql }, date: string, name: string) => holidays.renameHoliday(sql, date, name)),
    absensiDeleteHoliday: write(({ sql }, date: string) => holidays.deleteHoliday(sql, date)),
    absensiListLocations: read(({ sql }, search: string) => locations.listLocations(sql, search)),
    absensiSaveLocation: write(({ sql }, input: LocationInput, id?: number) => locations.saveLocation(sql, input, id)),
    absensiDeleteLocation: write(({ sql }, id: number) => locations.deleteLocation(sql, id)),
    absensiListEmployees: read(({ sql }, search: string) => employees.listEmployees(sql, search)),
    absensiCreateEmployee: write(({ env, storage }, token: string | null, input: unknown) => employees.createEmployee(storage, env.AUTH_PEPPER, token, input)),
    absensiUpdateEmployee: write(({ storage }, id: number, input: unknown) => employees.updateEmployee(storage, id, input, new Date())),
    absensiTodayStatus: read(({ sql }, userId: number) => attendance.getToday(sql, userId, new Date())),
    absensiCheckIn: write(({ sql }, userId: number, position: Position, photoKey: string, face?: unknown, outside: Outside | null = null) => attendance.checkIn(sql, userId, position, photoKey, new Date(), face, outside)),
    absensiCheckOut: write(({ sql }, userId: number, position: Position, photoKey: string, face?: unknown, outside: Outside | null = null) => attendance.checkOut(sql, userId, position, photoKey, new Date(), face, outside)),
    absensiCheckOutWithOvertime: write(({ storage }, userId: number, position: Position, photoKey: string, overtimeKey: string, face?: unknown, outside: Outside | null = null) => overtime.checkOutWithOvertime(storage, userId, position, photoKey, overtimeKey, new Date(), face, outside)),
    absensiEnrollFace: write(({ sql }, userId: number, descriptor: number[]) => face.enrollFace(sql, userId, descriptor)),
    absensiResetFace: write(({ sql }, userId: number) => face.resetFace(sql, userId)),
    absensiAttendancePhotoKey: read(({ sql }, viewer: { id: number; admin: boolean }, attendanceId: number, kind: PhotoKind) => attendance.photoKey(sql, viewer, attendanceId, kind)),
    absensiSaveReport: write(({ sql }, userId: number, kind: ReportKind, note: string, photoKey: string) => attendance.saveReport(sql, userId, kind, note, photoKey, new Date())),
    absensiListMyLeave: read(({ sql }, userId: number, search: string) => leave.listMyLeave(sql, userId, search)),
    absensiListAllLeave: read(({ sql }, search: string) => leave.listAllLeave(sql, search)),
    absensiCreateLeave: write(({ sql }, userId: number, input: LeaveInput, attachmentKey: string | null) => leave.createLeave(sql, userId, input, attachmentKey)),
    absensiDecideLeave: write(({ sql }, adminId: number, id: number, status: 'approved' | 'rejected') => leave.decideLeave(sql, adminId, id, status)),
    absensiCancelLeaveApproval: write(({ sql }, adminId: number, id: number) => leave.cancelApproval(sql, adminId, id)),
    absensiWithdrawLeave: write(({ sql }, userId: number, id: number) => leave.withdrawLeave(sql, userId, id)),
    absensiDashboard: read(({ sql }) => reports.getDashboard(sql, new Date())),
    absensiListReports: read(({ sql }, search: string) => reports.listReports(sql, search)),
    absensiGetReport: read(({ sql }, id: number) => reports.getReport(sql, id)),
    absensiExportReport: read(({ sql }, search: string) => reports.exportCsv(sql, search)),
    absensiMonthRecap: read(({ sql }, month?: string) => monthRecap(sql, month, new Date())),
    absensiCreateCorrection: write(({ storage }, adminId: number, input: NewCorrection) => corrections.createCorrection(storage, adminId, input, new Date())),
    absensiUpdateCorrection: write(({ storage }, adminId: number, id: number, fields: CorrectionFields) => corrections.updateCorrection(storage, adminId, id, fields, new Date())),
    absensiDeleteManual: write(({ storage }, adminId: number, id: number, note: string) => corrections.deleteManual(storage, adminId, id, note)),
    absensiListDeletions: read(({ sql }, search: string) => corrections.listDeletions(sql, search)),
    absensiPreviewRecompute: read(({ sql }, month?: string) => previewRecompute(sql, month, new Date())),
    absensiApplyRecompute: write(({ storage }, adminId: number, month?: string) => applyRecompute(storage, adminId, month, new Date())),
    absensiLeaveAttachmentKey: read(({ sql }, viewer: { id: number; admin: boolean }, id: number) => leave.attachmentKey(sql, viewer, id)),
    absensiTodayOvertime: read(({ sql }, userId: number) => overtime.getTodayOvertime(sql, userId, new Date())),
    absensiStartOvertime: write(({ sql }, userId: number, position: Position, photoKey: string, input: OvertimeStart, face?: unknown, outside: Outside | null = null) => overtime.startOvertime(sql, userId, position, photoKey, input, new Date(), face, outside)),
    absensiFinishOvertime: write(({ sql }, userId: number, position: Position, photoKey: string, face?: unknown, outside: Outside | null = null) => overtime.finishOvertime(sql, userId, position, photoKey, new Date(), face, outside)),
    absensiListMyOvertime: read(({ sql }, userId: number, search: string) => overtime.listMyOvertime(sql, userId, search)),
    absensiListAllOvertime: read(({ sql }, search: string) => overtime.listAllOvertime(sql, search)),
    absensiGetOvertime: read(({ sql }, id: number) => overtime.getOvertime(sql, id)),
    absensiCorrectOvertime: write(({ storage }, adminId: number, id: number, fields: OvertimeCorrection) => overtime.correctOvertime(storage, adminId, id, fields, new Date())),
    absensiOvertimePhotoKey: read(({ sql }, viewer: { id: number; admin: boolean }, id: number, kind: OvertimePhotoKind) => overtime.overtimePhotoKey(sql, viewer, id, kind)),
    absensiReview: read(({ sql }) => review.listReview(sql, new Date())),
    absensiReviewDecided: read(({ sql }) => review.listDecided(sql)),
    absensiReviewCount: read(({ sql }) => review.countReview(sql, new Date())),
    absensiDecideRequest: write(({ storage }, adminId: number, id: number, decision: RequestDecision) => review.decideRequest(storage, adminId, id, decision, new Date())),
    absensiRequestPhotoKey: read(({ sql }, viewer: { id: number; admin: boolean }, id: number) => review.requestPhotoKey(sql, viewer, id)),
    absensiCreateProblem: write(({ sql }, userId: number, input: ProblemInput) => review.createProblem(sql, userId, input, new Date())),
    absensiDecideProblem: write(({ sql }, adminId: number, id: number, decision: ProblemDecision) => review.decideProblem(sql, adminId, id, decision, new Date())),
    absensiListMyAttendance: read(({ sql }, userId: number, search: string) => attendance.listMyAttendance(sql, userId, search)),
    absensiPhotoTrash: read(({ sql }) => trash.photoTrash(sql)),
    absensiForgetPhotoTrash: write(({ sql }, lastId: number) => trash.forgetPhotoTrash(sql, lastId)),
    absensiAttendanceMonth: read(({ sql }, userId: number, month: string | undefined) => attendance.monthContext(sql, userId, month, new Date())),
  },
  // The account's rows are gone and the triggers queued their photos.
  userDeleted: (env) => emptyPhotoTrash(env),
})
export default plugin

declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }
