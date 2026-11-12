import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as infaq from '@/features/infaq/server'
import * as auth from '@/features/auth/server'
import * as notes from '@/features/notes/server'
import * as settings from '@/features/settings/server'
import type { NoteInput } from '@/features/notes/contract'

type InfaqArgs<T extends (...args: never[]) => unknown> = Parameters<T> extends [DurableObjectState, Cloudflare.Env, ...infer Rest] ? Rest : never

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 */
export class InfaqlinkDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  getLink(...args: InfaqArgs<typeof infaq.getLink>) { return infaq.getLink(this.ctx, this.env, ...args) }
  listPublicLinks(...args: InfaqArgs<typeof infaq.listPublicLinks>) { return infaq.listPublicLinks(this.ctx, this.env, ...args) }
  gateSettings(...args: InfaqArgs<typeof infaq.gateSettings>) { return infaq.gateSettings(this.ctx, this.env, ...args) }
  brand(...args: InfaqArgs<typeof infaq.brand>) { return infaq.brand(this.ctx, this.env, ...args) }
  brandLogo(...args: InfaqArgs<typeof infaq.brandLogo>) { return infaq.brandLogo(this.ctx, this.env, ...args) }
  gateView(...args: InfaqArgs<typeof infaq.gateView>) { return infaq.gateView(this.ctx, this.env, ...args) }
  paymentStatus(...args: InfaqArgs<typeof infaq.paymentStatus>) { return infaq.paymentStatus(this.ctx, this.env, ...args) }
  createPayment(...args: InfaqArgs<typeof infaq.createPayment>) { return infaq.createPayment(this.ctx, this.env, ...args) }
  handleCallback(...args: InfaqArgs<typeof infaq.handleCallback>) { return infaq.handleCallback(this.ctx, this.env, ...args) }
  dashboard(...args: InfaqArgs<typeof infaq.dashboard>) { return infaq.dashboard(this.ctx, this.env, ...args) }
  linkReport(...args: InfaqArgs<typeof infaq.linkReport>) { return infaq.linkReport(this.ctx, this.env, ...args) }
  listTransactions(...args: InfaqArgs<typeof infaq.listTransactions>) { return infaq.listTransactions(this.ctx, this.env, ...args) }
  transaction(...args: InfaqArgs<typeof infaq.transaction>) { return infaq.transaction(this.ctx, this.env, ...args) }
  exportTransactions(...args: InfaqArgs<typeof infaq.exportTransactions>) { return infaq.exportTransactions(this.ctx, this.env, ...args) }
  archivableExpired(...args: InfaqArgs<typeof infaq.archivableExpired>) { return infaq.archivableExpired(this.ctx, this.env, ...args) }
  archiveExpired(...args: InfaqArgs<typeof infaq.archiveExpired>) { return infaq.archiveExpired(this.ctx, this.env, ...args) }
  cancelTransaction(...args: InfaqArgs<typeof infaq.cancelTransaction>) { return infaq.cancelTransaction(this.ctx, this.env, ...args) }
  recheckTransaction(...args: InfaqArgs<typeof infaq.recheckTransaction>) { return infaq.recheckTransaction(this.ctx, this.env, ...args) }
  adminListLinks(...args: InfaqArgs<typeof infaq.adminListLinks>) { return infaq.adminListLinks(this.ctx, this.env, ...args) }
  createLink(...args: InfaqArgs<typeof infaq.createLink>) { return infaq.createLink(this.ctx, this.env, ...args) }
  updateLink(...args: InfaqArgs<typeof infaq.updateLink>) { return infaq.updateLink(this.ctx, this.env, ...args) }
  listVouchers(...args: InfaqArgs<typeof infaq.listVouchers>) { return infaq.listVouchers(this.ctx, this.env, ...args) }
  createVoucher(...args: InfaqArgs<typeof infaq.createVoucher>) { return infaq.createVoucher(this.ctx, this.env, ...args) }
  setVoucherActive(...args: InfaqArgs<typeof infaq.setVoucherActive>) { return infaq.setVoucherActive(this.ctx, this.env, ...args) }
  listAudit(...args: InfaqArgs<typeof infaq.listAudit>) { return infaq.listAudit(this.ctx, this.env, ...args) }
  infaqSettings(...args: InfaqArgs<typeof infaq.infaqSettings>) { return infaq.infaqSettings(this.ctx, this.env, ...args) }
  saveGateSettings(...args: InfaqArgs<typeof infaq.saveGateSettings>) { return infaq.saveGateSettings(this.ctx, this.env, ...args) }
  saveBrandSettings(...args: InfaqArgs<typeof infaq.saveBrandSettings>) { return infaq.saveBrandSettings(this.ctx, this.env, ...args) }
  saveBrandLogo(...args: InfaqArgs<typeof infaq.saveBrandLogo>) { return infaq.saveBrandLogo(this.ctx, this.env, ...args) }
  saveDuitku(...args: InfaqArgs<typeof infaq.saveDuitku>) { return infaq.saveDuitku(this.ctx, this.env, ...args) }
  testDuitku(...args: InfaqArgs<typeof infaq.testDuitku>) { return infaq.testDuitku(this.ctx, this.env, ...args) }
  importBatch(...args: InfaqArgs<typeof infaq.importBatch>) { return infaq.importBatch(this.ctx, this.env, ...args) }
  override fetch(req: Request) { return infaq.fetch(this.ctx, this.env, req) }
  override alarm() { return infaq.alarm(this.ctx, this.env) }
  override webSocketMessage() { return infaq.webSocketMessage(this.ctx, this.env) }
  override webSocketClose(ws: WebSocket, code: number) { return infaq.webSocketClose(this.ctx, this.env, ws, code) }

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
