import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
import * as notes from '@/features/notes/server'
import * as settings from '@/features/settings/server'
import * as restoScope from '@/features/resto/scope'
import * as restoCompany from '@/features/resto/company'
import * as restoOutlet from '@/features/resto/outlet'
import * as restoMembers from '@/features/resto/members'
import * as restoSetup from '@/features/resto/setup'
import * as restoCatalog from '@/features/resto/catalog'
import * as restoMenu from '@/features/resto/menu'
import * as restoBills from '@/features/resto/bills'
import * as restoItems from '@/features/resto/items'
import * as restoFulfillment from '@/features/resto/fulfillment'
import * as restoQueues from '@/features/resto/queues'
import * as restoSplit from '@/features/resto/split'
import * as restoSettlement from '@/features/resto/settlement'
import * as restoClosure from '@/features/resto/closure'
import * as restoLive from '@/features/resto/live'
import * as restoReports from '@/features/resto/reports'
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
    restoLive.enableAutoPong(ctx)
  }

  /** After a write: push the recorded restaurant changes to open WebSockets. */
  private done<T>(result: T): T { restoLive.flush(this.ctx); return result }
  /** After a membership change: drop the member's sockets so they reconnect and are checked again. */
  private revoked<T>(result: T, memberId: number): T { if (!(result && typeof result === 'object' && 'error' in result)) restoLive.closeUser(this.ctx, memberId); return result }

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
  restoUpdateMember(userId: number, companyId: number, memberId: number, input: unknown) { return this.revoked(restoMembers.updateMember(this.ctx.storage, userId, companyId, memberId, input), memberId) }
  restoSetStaffRole(userId: number, companyId: number, memberId: number, outletId: number, input: unknown) { return this.revoked(restoMembers.setStaffRole(this.ctx.storage, userId, companyId, memberId, outletId, input), memberId) }
  restoOutlet(userId: number, outletId: number) { return restoOutlet.getOutlet(this.sql, userId, outletId) }
  restoUpdateReceipt(userId: number, outletId: number, input: unknown) { return restoOutlet.updateReceipt(this.ctx.storage, userId, outletId, input) }
  restoStations(userId: number, outletId: number) { return restoSetup.listStations(this.sql, userId, outletId) }
  restoCreateStation(userId: number, outletId: number, input: unknown) { return restoSetup.createStation(this.ctx.storage, userId, outletId, input) }
  restoUpdateStation(userId: number, outletId: number, stationId: number, input: unknown) { return restoSetup.updateStation(this.ctx.storage, userId, outletId, stationId, input) }
  restoTables(userId: number, outletId: number) { return restoSetup.listTables(this.sql, userId, outletId) }
  restoCreateTable(userId: number, outletId: number, input: unknown) { return restoSetup.createTable(this.ctx.storage, userId, outletId, input) }
  restoUpdateTable(userId: number, outletId: number, tableId: number, input: unknown) { return restoSetup.updateTable(this.ctx.storage, userId, outletId, tableId, input) }
  restoStaff(userId: number, outletId: number) { return restoSetup.listStaff(this.sql, userId, outletId) }
  restoSetStations(userId: number, outletId: number, staffUserId: number, input: unknown) { return restoSetup.setStationAssignments(this.ctx.storage, userId, outletId, staffUserId, input) }
  restoCategories(userId: number, companyId: number) { return restoCatalog.listCategories(this.sql, userId, companyId) }
  restoCreateCategory(userId: number, companyId: number, input: unknown) { return restoCatalog.createCategory(this.ctx.storage, userId, companyId, input) }
  restoUpdateCategory(userId: number, companyId: number, id: number, input: unknown) { return restoCatalog.updateCategory(this.ctx.storage, userId, companyId, id, input) }
  restoCatalogModifiers(userId: number, companyId: number) { return restoCatalog.listModifiers(this.sql, userId, companyId) }
  restoCreateModifier(userId: number, companyId: number, input: unknown) { return restoCatalog.createModifier(this.ctx.storage, userId, companyId, input) }
  restoUpdateModifier(userId: number, companyId: number, id: number, input: unknown) { return restoCatalog.updateModifier(this.ctx.storage, userId, companyId, id, input) }
  restoProducts(userId: number, companyId: number) { return restoCatalog.listProducts(this.sql, userId, companyId) }
  restoCreateProduct(userId: number, companyId: number, input: unknown) { return restoCatalog.createProduct(this.ctx.storage, userId, companyId, input) }
  restoUpdateProduct(userId: number, companyId: number, productId: number, input: unknown) { return restoCatalog.updateProduct(this.ctx.storage, userId, companyId, productId, input) }
  restoSetProductModifiers(userId: number, companyId: number, productId: number, input: unknown) { return restoCatalog.setProductModifiers(this.ctx.storage, userId, companyId, productId, input) }
  restoMenu(userId: number, outletId: number) { return restoMenu.listMenu(this.sql, userId, outletId) }
  restoUpdateMenuEntry(userId: number, outletId: number, productId: number, input: unknown) { return restoMenu.updateMenuEntry(this.ctx.storage, userId, outletId, productId, input) }
  restoOutletModifiers(userId: number, outletId: number) { return restoMenu.listOutletModifiers(this.sql, userId, outletId) }
  restoUpdateOutletModifier(userId: number, outletId: number, modifierId: number, input: unknown) { return restoMenu.updateOutletModifier(this.ctx.storage, userId, outletId, modifierId, input) }
  restoBills(userId: number, outletId: number) { return restoBills.listBills(this.sql, userId, outletId) }
  restoCreateBill(userId: number, outletId: number, input: unknown) { return this.done(restoBills.createBill(this.ctx.storage, userId, outletId, input)) }
  restoBill(userId: number, outletId: number, billId: number) { return restoBills.getBill(this.sql, userId, outletId, billId) }
  restoUpdateBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoBills.updateBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoCancelBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoBills.cancelBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoAddItem(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoItems.addItem(this.ctx.storage, userId, outletId, billId, input)) }
  restoEditItem(userId: number, outletId: number, billId: number, itemId: number, input: unknown) { return this.done(restoItems.editItem(this.ctx.storage, userId, outletId, billId, itemId, input)) }
  restoCancelItem(userId: number, outletId: number, billId: number, itemId: number, input: unknown) { return this.done(restoItems.cancelItem(this.ctx.storage, userId, outletId, billId, itemId, input)) }
  restoSubmitBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoFulfillment.submitBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoSplitBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoSplit.splitBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoItemStatus(userId: number, outletId: number, itemId: number, input: unknown) { return this.done(restoFulfillment.changeStatus(this.ctx.storage, userId, outletId, itemId, input)) }
  restoKitchenQueue(userId: number, outletId: number, stationId: number | null) { return restoQueues.kitchenQueue(this.sql, userId, outletId, stationId) }
  restoCompanyReport(userId: number, companyId: number, query: restoReports.ReportQuery) { return restoReports.companyReport(this.sql, userId, companyId, query) }
  restoOutletReport(userId: number, outletId: number, query: restoReports.ReportQuery) { return restoReports.outletReport(this.sql, userId, outletId, query) }
  restoCompanyAudit(userId: number, companyId: number, query: { limit?: string; before?: string; outletId?: string }) { return restoReports.companyAudit(this.sql, userId, companyId, query) }
  restoOutletAudit(userId: number, outletId: number, query: { limit?: string; before?: string }) { return restoReports.outletAudit(this.sql, userId, outletId, query) }
  restoCanListen(userId: number, outletId: number) { return restoLive.canListen(this.sql, userId, outletId) }
  restoReadyList(userId: number, outletId: number) { return restoQueues.readyList(this.sql, userId, outletId) }
  restoSettleBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoSettlement.settleBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoReceipt(userId: number, outletId: number, billId: number) { return restoSettlement.getReceipt(this.sql, userId, outletId, billId) }
  restoCloseBill(userId: number, outletId: number, billId: number, input: unknown) { return this.done(restoClosure.closeBill(this.ctx.storage, userId, outletId, billId, input)) }
  restoReleaseTable(userId: number, outletId: number, tableId: number, input: unknown) { return this.done(restoClosure.releaseTable(this.ctx.storage, userId, outletId, tableId, input)) }
  restoOccupiedTables(userId: number, outletId: number) { return restoClosure.occupiedTables(this.sql, userId, outletId) }

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return notes.saveNote(this.sql, userId, input, id) }
  deleteNote(userId: number, id: number) { return notes.deleteNote(this.sql, userId, id) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }
  /** WebSocket upgrades only (live restaurant updates); everything else is RPC. Tags come from the Worker route that checked access. */
  override fetch(request: Request) { return restoLive.accept(this.ctx, request) }
}

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
