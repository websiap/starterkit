import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as settings from '@/features/settings/server'
import * as realtime from '@/features/expenses/realtime'
import * as expenses from '@/features/expenses/server'
import { authorized, prepareReceiptDigest } from '@/features/expenses/access'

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

  async fetch(request: Request) { return realtime.connect(this.ctx, this.sql, await auth.sessionHash(request.headers.get('X-Session-Token'))) }
  webSocketMessage(socket: WebSocket, _message: string | ArrayBuffer) { realtime.receive(this.sql, socket) }
  webSocketClose(socket: WebSocket, code: number) { socket.close(code === 1005 || code === 1006 ? 1000 : code) }
  webSocketError(socket: WebSocket) { socket.close(1011, 'Koneksi berakhir') }

  listExpenses(token: string | null, query: { start?: unknown; end?: unknown; accountId?: unknown }) { return authorized(this.ctx, this.ctx.storage, token, false, (id) => expenses.listExpenses(this.ctx.storage, id, query)) }
  getExpense(token: string | null, id: unknown, accountId?: unknown) { return authorized(this.ctx, this.ctx.storage, token, false, (userId) => expenses.getExpense(this.ctx.storage, userId, id, accountId)) }
  async createExpense(token: string | null, input: unknown) { const digest = await prepareReceiptDigest(input); return authorized(this.ctx, this.ctx.storage, token, true, (id) => expenses.createExpense(this.ctx.storage, id, input, digest)) }
  updateExpense(token: string | null, id: unknown, input: unknown) { return authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.updateExpense(this.ctx.storage, userId, id, input)) }
  deleteExpense(token: string | null, id: unknown, input: unknown) { return authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.deleteExpense(this.ctx.storage, userId, id, input)) }
  createCategory(token: string | null, input: unknown) { return authorized(this.ctx, this.ctx.storage, token, true, (id) => expenses.createCategory(this.ctx.storage, id, input)) }
  updateCategory(token: string | null, id: unknown, input: unknown) { return authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.updateCategory(this.ctx.storage, userId, id, input)) }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  login(username: unknown, password: unknown, clientKey: unknown) { return auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey) }
  async logout(token: string | null) { const result = await auth.logout(this.ctx.storage, token); realtime.notify(this.ctx, this.sql); return result }
  async changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { const result = await auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword); realtime.notify(this.ctx, this.sql); return result }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input) }
  async updateUser(token: string | null, id: unknown, input: unknown) { const result = await auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input); realtime.notify(this.ctx, this.sql); return result }
  async deleteUser(token: string | null, id: unknown) { const result = await auth.deleteUser(this.ctx.storage, token, id); realtime.notify(this.ctx, this.sql); return result }
  async recoverAdmin(username: unknown, password: unknown) { const result = await auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password); realtime.notify(this.ctx, this.sql); return result }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  async saveSettings(token: string | null, sectionId: string, changes: unknown) { const result = await settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes); realtime.notify(this.ctx, this.sql); return result }
  publicSettings() { return settings.publicSettings(this.sql) }
}

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
