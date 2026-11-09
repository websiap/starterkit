import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as merchants from '@/features/merchants/server'
import * as invoices from '@/features/invoices/server'
import * as callbacks from '@/features/callbacks/server'
import * as gobiz from '@/features/gobiz/server'
import * as overview from '@/features/overview/server'
import type { GobizOutlet } from '@/features/gobiz/contract'
import * as bridge from './bridge'
import * as live from './live'
import type { MerchantInput } from '@/features/merchants/contract'
import type { InvoiceInput } from '@/features/invoices/contract'
import * as settings from '@/features/settings/server'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 */
export class GobizBridgeDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
    live.enableAutoPong(ctx)
  }

  /** After a write: point the alarm at the next due work and push recorded changes to open WebSockets. */
  private async done<T>(result: T) {
    await bridge.scheduleAlarm(this.ctx.storage)
    live.flush(this.ctx)
    return result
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
  /** The GoBiz portal values (host, app version) from the settings. The login routes run outside this object and ask here. */
  gobizConfig() { return gobiz.gobizConfig(this.sql) }

  listMerchants(userId: number) { return merchants.listMerchants(this.sql, userId) }
  getMerchant(userId: number, id: string) { return merchants.getMerchant(this.sql, userId, id) }
  createMerchant(userId: number, id: string, input: MerchantInput, now: number) { return merchants.createMerchant(this.sql, userId, id, input, now) }
  updateMerchant(userId: number, id: string, input: MerchantInput, now: number) { return merchants.updateMerchant(this.sql, userId, id, input, now) }
  deleteMerchant(userId: number, id: string) { return merchants.deleteMerchant(this.sql, userId, id) }
  setApiKey(userId: number, id: string, keyHash: string, keyPrefix: string, secretSealed: string, now: number) { return merchants.setApiKey(this.sql, userId, id, keyHash, keyPrefix, secretSealed, now) }
  setCallbackSecret(userId: number, id: string, secretSealed: string, now: number) { return merchants.setCallbackSecret(this.sql, userId, id, secretSealed, now) }
  merchantForApiKey(keyHash: string) { return merchants.merchantForApiKey(this.sql, keyHash) }

  hitRateLimit(key: string, now: number, limit?: number, windowMs?: number) { return invoices.hitRateLimit(this.sql, key, now, limit, windowMs) }
  createInvoice(merchantId: string, id: string, input: InvoiceInput, now: number) { return this.done(invoices.createInvoice(this.sql, merchantId, id, input, now, Math.random)) }
  getInvoice(merchantId: string, id: string) { return invoices.getInvoice(this.sql, merchantId, id) }
  invoiceStatuses(merchantId: string, ids: string[]) { return invoices.invoiceStatuses(this.sql, merchantId, ids) }
  cancelInvoice(merchantId: string, id: string) { return this.done(invoices.cancelInvoice(this.sql, merchantId, id)) }
  listInvoices(userId: number, merchantId: string, search: string) { return invoices.listInvoices(this.sql, userId, merchantId, search) }
  createManualInvoice(userId: number, merchantId: string, id: string, input: InvoiceInput) { return this.done(invoices.createManualInvoice(this.sql, userId, merchantId, id, input, Date.now(), Math.random)) }
  getInvoiceDetail(userId: number, merchantId: string, id: string) { return invoices.getInvoiceDetail(this.sql, userId, merchantId, id) }
  cancelOwnInvoice(userId: number, merchantId: string, id: string) { return this.done(invoices.cancelOwnInvoice(this.sql, userId, merchantId, id)) }
  findPublicInvoice(id: string) { return invoices.findPublicInvoice(this.sql, id) }

  listCallbacks(userId: number, merchantId: string, search: string) { return callbacks.listCallbacks(this.sql, userId, merchantId, search) }
  retryCallback(userId: number, merchantId: string, deliveryId: string) { return this.done(callbacks.retryCallback(this.sql, userId, merchantId, deliveryId, Date.now())) }
  async sendTestPing(userId: number, merchantId: string) { return this.done(await bridge.sendTestPing(this.ctx.storage, this.env, userId, merchantId)) }
  getGobizConnection(userId: number, merchantId: string) { return gobiz.getConnection(this.sql, userId, merchantId) }
  saveGobizSession(userId: number, merchantId: string, account: string, accessSealed: string, refreshSealed: string | null, outlets: GobizOutlet[]) { return this.done(gobiz.saveSession(this.sql, userId, merchantId, account, accessSealed, refreshSealed, outlets, Date.now())) }
  saveGobizOtp(userId: number, merchantId: string, phone: string, tokenSealed: string, deviceId: string, expiresAt: number) { return gobiz.saveOtpChallenge(this.sql, userId, merchantId, phone, tokenSealed, deviceId, expiresAt, Date.now()) }
  takeGobizOtp(userId: number, merchantId: string) { return gobiz.takeOtpChallenge(this.sql, userId, merchantId, Date.now()) }
  chooseGobizOutlet(userId: number, merchantId: string, outletId: string) { return this.done(gobiz.chooseOutlet(this.sql, userId, merchantId, outletId, Date.now())) }
  disconnectGobiz(userId: number, merchantId: string) { return this.done(gobiz.disconnect(this.sql, userId, merchantId, Date.now())) }
  bridgeOverview() { return overview.bridgeOverview(this.sql, Date.now()) }
  override async alarm() { await bridge.runAlarm(this.ctx.storage, this.env); live.flush(this.ctx) }
  /** WebSocket upgrades only (live updates); everything else is RPC. Tags come from the Worker route that checked access. */
  override fetch(request: Request) { return live.accept(this.ctx, request) }
}

/**
 * The only place that chooses a GobizBridgeDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
