import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as notes from '@/features/notes/server'
import * as settings from '@/features/settings/server'
import * as restoScope from '@/features/resto/scope'
import * as restoCompany from '@/features/resto/company'
import * as restoOutlet from '@/features/resto/outlet'
import * as restoMembers from '@/features/resto/members'
import type { NoteInput } from '@/features/notes/contract'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 */
export class Db extends DurableObject<Cloudflare.Env> {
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

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes) }
  publicSettings() { return settings.publicSettings(this.sql) }

  restoMe(userId: number) { return restoScope.me(this.sql, userId) }
  restoCreateCompany(token: string | null, input: unknown) { return restoCompany.createCompany(this.ctx.storage, token, input) }
  restoCompany(userId: number, companyId: number) { return restoCompany.getCompany(this.sql, userId, companyId) }
  restoRenameCompany(userId: number, companyId: number, input: unknown) { return restoCompany.renameCompany(this.ctx.storage, userId, companyId, input) }
  restoOutlets(userId: number, companyId: number) { return restoOutlet.listOutlets(this.sql, userId, companyId) }
  restoCreateOutlet(userId: number, companyId: number, input: unknown) { return restoOutlet.createOutlet(this.ctx.storage, userId, companyId, input) }
  restoUpdateOutlet(userId: number, companyId: number, outletId: number, input: unknown) { return restoOutlet.updateOutlet(this.ctx.storage, userId, companyId, outletId, input) }
  restoMembers(userId: number, companyId: number) { return restoMembers.listMembers(this.sql, userId, companyId) }
  restoAddMember(userId: number, companyId: number, input: unknown) { return restoMembers.addMember(this.ctx.storage, this.env.AUTH_PEPPER, userId, companyId, input) }
  restoUpdateMember(userId: number, companyId: number, memberId: number, input: unknown) { return restoMembers.updateMember(this.ctx.storage, userId, companyId, memberId, input) }
  restoSetStaffRole(userId: number, companyId: number, memberId: number, outletId: number, input: unknown) { return restoMembers.setStaffRole(this.ctx.storage, userId, companyId, memberId, outletId, input) }

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return notes.saveNote(this.sql, userId, input, id) }
  deleteNote(userId: number, id: number) { return notes.deleteNote(this.sql, userId, id) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }
}

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
