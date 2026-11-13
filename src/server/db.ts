import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as shifts from '@/features/shifts/server'
import type { ShiftInput } from '@/features/shifts/contract'
import * as holidays from '@/features/holidays/server'
import type { Holiday } from '@/features/holidays/contract'
import * as legacy from '@/features/legacy/server'
import * as locations from '@/features/locations/server'
import type { LocationInput } from '@/features/locations/contract'
import * as employees from '@/features/employees/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as settings from '@/features/settings/server'
import * as attendance from '@/features/attendance/server'
import type { PhotoKind, Position, ReportKind } from '@/features/attendance/contract'
import * as face from '@/features/face/server'
import * as leave from '@/features/leave/server'
import * as overtime from '@/features/overtime/server'
import type { OvertimePhotoKind, OvertimeStart } from '@/features/overtime/contract'
import * as reports from '@/features/reports/server'
import * as corrections from '@/features/reports/corrections'
import type { CorrectionFields, NewCorrection } from '@/features/reports/contract'
import type { LeaveInput } from '@/features/leave/contract'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 *
 * Every method that writes (INSERT, UPDATE, DELETE, DDL; also only to short-lived tables) wraps its
 * body in `this.#lock.write(...)`, so a database backup sees a consistent snapshot. Methods that only
 * read must not. List every method in `METHOD_KINDS` below: tests/backup-lock.test.ts fails for a
 * method that is not listed, and checks that each `write` waits for a backup and each `read` does not
 * (docs/backup/SPEC.md, "Consistency").
 */
export class Db extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  readonly #lock = new WriteLock()
  readonly #tickets = new BackupTickets()

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: Db) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
  }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  login(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  logout(token: string | null) { return this.#lock.write(() => auth.logout(this.ctx.storage, token)) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return this.#lock.write(() => auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword)) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return this.#lock.write(() => auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input)) }
  updateUser(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input)) }
  deleteUser(token: string | null, id: unknown) { return this.#lock.write(() => auth.deleteUser(this.ctx.storage, token, id)) }
  recoverAdmin(username: unknown, password: unknown) { return this.#lock.write(() => auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password)) }

  listShifts(search: string) { return shifts.listShifts(this.sql, search) }
  saveShift(input: ShiftInput, id?: number) { return this.#lock.write(() => shifts.saveShift(this.sql, input, id)) }
  deleteShift(id: number) { return this.#lock.write(() => shifts.deleteShift(this.sql, id)) }
  /** One-time import from the old app; reachable only through this RPC stub (scripts/import-zaduna.ts), never through a route. */
  importLegacy(batch: unknown) { return this.#lock.write(() => legacy.importBatch(this.ctx.storage, batch)) }
  listHolidays(search: string) { return holidays.listHolidays(this.sql, search) }
  createHoliday(input: Holiday) { return this.#lock.write(() => holidays.createHoliday(this.sql, input)) }
  renameHoliday(date: string, name: string) { return this.#lock.write(() => holidays.renameHoliday(this.sql, date, name)) }
  deleteHoliday(date: string) { return this.#lock.write(() => holidays.deleteHoliday(this.sql, date)) }
  listLocations(search: string) { return locations.listLocations(this.sql, search) }
  saveLocation(input: LocationInput, id?: number) { return this.#lock.write(() => locations.saveLocation(this.sql, input, id)) }
  deleteLocation(id: number) { return this.#lock.write(() => locations.deleteLocation(this.sql, id)) }
  listEmployees(search: string) { return employees.listEmployees(this.sql, search) }
  createEmployee(token: string | null, input: unknown) { return this.#lock.write(() => employees.createEmployee(this.ctx.storage, this.env.AUTH_PEPPER, token, input)) }
  updateEmployee(id: number, input: unknown) { return this.#lock.write(() => employees.updateEmployee(this.ctx.storage, id, input)) }
  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }
  todayStatus(userId: number) { return attendance.getToday(this.sql, userId, new Date()) }
  checkIn(userId: number, position: Position, photoKey: string, face?: unknown) { return this.#lock.write(() => attendance.checkIn(this.sql, userId, position, photoKey, new Date(), face)) }
  checkOut(userId: number, position: Position, photoKey: string, face?: unknown) { return this.#lock.write(() => attendance.checkOut(this.sql, userId, position, photoKey, new Date(), face)) }
  enrollFace(userId: number, descriptor: number[]) { return this.#lock.write(() => face.enrollFace(this.sql, userId, descriptor)) }
  resetFace(userId: number) { return this.#lock.write(() => face.resetFace(this.sql, userId)) }
  attendancePhotoKey(viewer: { id: number; admin: boolean }, attendanceId: number, kind: PhotoKind) { return attendance.photoKey(this.sql, viewer, attendanceId, kind) }
  saveReport(userId: number, kind: ReportKind, note: string, photoKey: string) { return this.#lock.write(() => attendance.saveReport(this.sql, userId, kind, note, photoKey, new Date())) }
  listMyLeave(userId: number, search: string) { return leave.listMyLeave(this.sql, userId, search) }
  listAllLeave(search: string) { return leave.listAllLeave(this.sql, search) }
  createLeave(userId: number, input: LeaveInput, attachmentKey: string | null) { return this.#lock.write(() => leave.createLeave(this.sql, userId, input, attachmentKey)) }
  decideLeave(adminId: number, id: number, status: 'approved' | 'rejected') { return this.#lock.write(() => leave.decideLeave(this.sql, adminId, id, status)) }
  dashboard() { return reports.getDashboard(this.sql, new Date()) }
  listReports(search: string) { return reports.listReports(this.sql, search) }
  getReport(id: number) { return reports.getReport(this.sql, id) }
  exportReport(search: string) { return reports.exportCsv(this.sql, search) }
  createCorrection(adminId: number, input: NewCorrection) { return this.#lock.write(() => corrections.createCorrection(this.ctx.storage, adminId, input, new Date())) }
  updateCorrection(adminId: number, id: number, fields: CorrectionFields) { return this.#lock.write(() => corrections.updateCorrection(this.ctx.storage, adminId, id, fields, new Date())) }
  leaveAttachmentKey(viewer: { id: number; admin: boolean }, id: number) { return leave.attachmentKey(this.sql, viewer, id) }
  todayOvertime(userId: number) { return overtime.getTodayOvertime(this.sql, userId, new Date()) }
  startOvertime(userId: number, position: Position, photoKey: string, input: OvertimeStart, face?: unknown) { return this.#lock.write(() => overtime.startOvertime(this.sql, userId, position, photoKey, input, new Date(), face)) }
  finishOvertime(userId: number, position: Position, photoKey: string, face?: unknown) { return this.#lock.write(() => overtime.finishOvertime(this.sql, userId, position, photoKey, new Date(), face)) }
  listMyOvertime(userId: number, search: string) { return overtime.listMyOvertime(this.sql, userId, search) }
  listAllOvertime(search: string) { return overtime.listAllOvertime(this.sql, search) }
  overtimePhotoKey(viewer: { id: number; admin: boolean }, id: number, kind: OvertimePhotoKind) { return overtime.overtimePhotoKey(this.sql, viewer, id, kind) }
  listMyAttendance(userId: number, search: string) { return attendance.listMyAttendance(this.sql, userId, search) }
  attendanceMonth(userId: number, month: string) { return attendance.monthContext(this.sql, userId, month, new Date()) }

  backupInfo(token: string | null) { return backup.backupInfo(this.ctx.storage, token) }
  createBackupTicket(token: string | null, password: unknown) { return this.#lock.write(() => backup.createBackupTicket(this.ctx.storage, this.env.AUTH_PEPPER, this.#tickets, token, password)) }
  /** Takes the write lock as the backup; not wrapped in `write`. */
  startBackup(token: string | null, ticket: unknown, mode?: BackupMode) { return backup.startBackup(this.ctx.storage, this.#lock, this.#tickets, token, ticket, mode) }
}

/**
 * Every RPC method of the class above, by kind. A project adds its own methods here; the backup tests
 * read this list, so they never need editing.
 */
export const METHOD_KINDS = {
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup',
    // Absensi
    'listShifts', 'listHolidays', 'listLocations', 'listEmployees', 'todayStatus', 'attendancePhotoKey', 'listMyLeave',
    'listAllLeave', 'dashboard', 'listReports', 'getReport', 'exportReport', 'leaveAttachmentKey', 'todayOvertime',
    'listMyOvertime', 'listAllOvertime', 'overtimePhotoKey', 'listMyAttendance', 'attendanceMonth'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings',
    // Updates auth_attempts.
    'createBackupTicket',
    // Absensi
    'saveShift', 'deleteShift', 'importLegacy', 'createHoliday', 'renameHoliday', 'deleteHoliday', 'saveLocation',
    'deleteLocation', 'createEmployee', 'updateEmployee', 'checkIn', 'checkOut', 'enrollFace', 'resetFace',
    'saveReport', 'createLeave', 'decideLeave', 'createCorrection', 'updateCorrection', 'startOvertime',
    'finishOvertime'],
} as const

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(Db.prototype).filter(name => name !== 'constructor')

/** The write lock of an `Db` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => Db.lockOf(instance as Db)

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
