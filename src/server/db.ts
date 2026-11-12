import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as shifts from '@/features/shifts/server'
import type { ShiftInput } from '@/features/shifts/contract'
import * as holidays from '@/features/holidays/server'
import type { Holiday } from '@/features/holidays/contract'
import * as legacy from '@/features/legacy/server'
import * as locations from '@/features/locations/server'
import type { LocationInput } from '@/features/locations/contract'
import * as employees from '@/features/employees/server'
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
 */
export class AbsensiDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
  }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  login(username: unknown, password: unknown, clientKey: unknown) { return auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  logout(token: string | null) { return auth.logout(this.ctx.storage, token) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input) }
  updateUser(token: string | null, id: unknown, input: unknown) { return auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input) }
  deleteUser(token: string | null, id: unknown) { return auth.deleteUser(this.ctx.storage, token, id) }
  recoverAdmin(username: unknown, password: unknown) { return auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password) }

  listShifts(search: string) { return shifts.listShifts(this.sql, search) }
  saveShift(input: ShiftInput, id?: number) { return shifts.saveShift(this.sql, input, id) }
  deleteShift(id: number) { return shifts.deleteShift(this.sql, id) }
  /** One-time import from the old app; reachable only through this RPC stub (scripts/import-zaduna.ts), never through a route. */
  importLegacy(batch: unknown) { return legacy.importBatch(this.ctx.storage, batch) }
  listHolidays(search: string) { return holidays.listHolidays(this.sql, search) }
  createHoliday(input: Holiday) { return holidays.createHoliday(this.sql, input) }
  renameHoliday(date: string, name: string) { return holidays.renameHoliday(this.sql, date, name) }
  deleteHoliday(date: string) { return holidays.deleteHoliday(this.sql, date) }
  listLocations(search: string) { return locations.listLocations(this.sql, search) }
  saveLocation(input: LocationInput, id?: number) { return locations.saveLocation(this.sql, input, id) }
  deleteLocation(id: number) { return locations.deleteLocation(this.sql, id) }
  listEmployees(search: string) { return employees.listEmployees(this.sql, search) }
  createEmployee(token: string | null, input: unknown) { return employees.createEmployee(this.ctx.storage, this.env.AUTH_PEPPER, token, input) }
  updateEmployee(id: number, input: unknown) { return employees.updateEmployee(this.ctx.storage, id, input) }
  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes) }
  publicSettings() { return settings.publicSettings(this.sql) }
  todayStatus(userId: number) { return attendance.getToday(this.sql, userId, new Date()) }
  checkIn(userId: number, position: Position, photoKey: string, face?: unknown) { return attendance.checkIn(this.sql, userId, position, photoKey, new Date(), face) }
  checkOut(userId: number, position: Position, photoKey: string, face?: unknown) { return attendance.checkOut(this.sql, userId, position, photoKey, new Date(), face) }
  enrollFace(userId: number, descriptor: number[]) { return face.enrollFace(this.sql, userId, descriptor) }
  resetFace(userId: number) { return face.resetFace(this.sql, userId) }
  attendancePhotoKey(viewer: { id: number; admin: boolean }, attendanceId: number, kind: PhotoKind) { return attendance.photoKey(this.sql, viewer, attendanceId, kind) }
  saveReport(userId: number, kind: ReportKind, note: string, photoKey: string) { return attendance.saveReport(this.sql, userId, kind, note, photoKey, new Date()) }
  listMyLeave(userId: number, search: string) { return leave.listMyLeave(this.sql, userId, search) }
  listAllLeave(search: string) { return leave.listAllLeave(this.sql, search) }
  createLeave(userId: number, input: LeaveInput, attachmentKey: string | null) { return leave.createLeave(this.sql, userId, input, attachmentKey) }
  decideLeave(adminId: number, id: number, status: 'approved' | 'rejected') { return leave.decideLeave(this.sql, adminId, id, status) }
  dashboard() { return reports.getDashboard(this.sql, new Date()) }
  listReports(search: string) { return reports.listReports(this.sql, search) }
  getReport(id: number) { return reports.getReport(this.sql, id) }
  exportReport(search: string) { return reports.exportCsv(this.sql, search) }
  createCorrection(adminId: number, input: NewCorrection) { return corrections.createCorrection(this.ctx.storage, adminId, input, new Date()) }
  updateCorrection(adminId: number, id: number, fields: CorrectionFields) { return corrections.updateCorrection(this.ctx.storage, adminId, id, fields, new Date()) }
  leaveAttachmentKey(viewer: { id: number; admin: boolean }, id: number) { return leave.attachmentKey(this.sql, viewer, id) }
  todayOvertime(userId: number) { return overtime.getTodayOvertime(this.sql, userId, new Date()) }
  startOvertime(userId: number, position: Position, photoKey: string, input: OvertimeStart, face?: unknown) { return overtime.startOvertime(this.sql, userId, position, photoKey, input, new Date(), face) }
  finishOvertime(userId: number, position: Position, photoKey: string, face?: unknown) { return overtime.finishOvertime(this.sql, userId, position, photoKey, new Date(), face) }
  listMyOvertime(userId: number, search: string) { return overtime.listMyOvertime(this.sql, userId, search) }
  listAllOvertime(search: string) { return overtime.listAllOvertime(this.sql, search) }
  overtimePhotoKey(viewer: { id: number; admin: boolean }, id: number, kind: OvertimePhotoKind) { return overtime.overtimePhotoKey(this.sql, viewer, id, kind) }
  listMyAttendance(userId: number, search: string) { return attendance.listMyAttendance(this.sql, userId, search) }
  attendanceMonth(userId: number, month: string) { return attendance.monthContext(this.sql, userId, month, new Date()) }
}

/**
 * The only place that chooses an AbsensiDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
