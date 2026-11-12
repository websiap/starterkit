import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as settings from '@/features/settings/server'
import * as ulaslink from '@/features/ulaslink/server'
import type { CreateBusinessInput, UpdateBusinessInput } from '@/features/ulaslink/contract'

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
  register(email: unknown, password: unknown, clientKey: unknown) { return auth.register(this.ctx.storage, this.env.AUTH_PEPPER, email, password, clientKey) }
  login(email: unknown, password: unknown, clientKey: unknown) { return auth.login(this.ctx.storage, this.env.AUTH_PEPPER, email, password, clientKey) }
  logout(token: string | null) { return auth.logout(this.ctx.storage, token) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword) }
  activateAccount(tokenInput: unknown, password: unknown) { return auth.activateAccount(this.ctx.storage, this.env.AUTH_PEPPER, tokenInput, password) }
  listOwners(token: string | null) { return auth.listOwners(this.ctx.storage, token) }
  handleOwnerAction(token: string | null, origin: string, body: unknown) { return auth.handleOwnerAction(this.ctx.storage, this.env.AUTH_PEPPER, token, origin, body) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  recoverAdmin(email: unknown, password: unknown) { return auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, email, password) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes) }
  publicSettings() { return settings.publicSettings(this.sql) }

  listBusinesses(token: string | null) { return ulaslink.listAuthorizedBusinesses(this.ctx.storage, token) }
  getBusiness(token: string | null, id: string) { return ulaslink.getAuthorizedBusiness(this.ctx.storage, token, id) }
  createBusiness(token: string | null, input: CreateBusinessInput) { return ulaslink.createBusiness(this.ctx.storage, token, input) }
  updateBusiness(token: string | null, id: string, input: UpdateBusinessInput) { return ulaslink.updateAuthorizedBusiness(this.ctx.storage, token, id, input) }
  deleteBusiness(token: string | null, id: string) { return ulaslink.deleteAuthorizedBusiness(this.ctx.storage, token, id) }
  lookupQrCode(token: string | null, code: string) { return ulaslink.lookupQrCode(this.ctx.storage, this.env.QR_SECRET, token, code) }
  getBusinessByQrCode(qrCode: string) { return ulaslink.getBusinessByQrCode(this.ctx.storage, qrCode) }
  getBusinessBySlug(slug: string) { return ulaslink.getBusinessBySlug(this.ctx.storage, slug) }
  recordScan(businessId: string) { return ulaslink.recordScan(this.ctx.storage, businessId) }
}

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
