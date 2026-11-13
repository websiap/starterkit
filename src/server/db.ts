import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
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
    restoLive.enableAutoPong(ctx)
  }

  /** After a write: push the recorded restaurant changes to open WebSockets. */
  #done<T>(result: T): T { restoLive.flush(this.ctx); return result }
  /** After a membership change: drop the member's sockets so they reconnect and are checked again. */
  #revoked<T>(result: T, memberId: number): T { if (!(result && typeof result === 'object' && 'error' in result)) restoLive.closeUser(this.ctx, memberId); return result }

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

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }

  restoMe(userId: number) { return restoScope.me(this.sql, userId) }
  restoCreateCompany(token: string | null, input: unknown) { return this.#lock.write(() => restoCompany.createCompany(this.ctx.storage, token, input)) }
  restoCompany(userId: number, companyId: number) { return restoCompany.getCompany(this.sql, userId, companyId) }
  restoRenameCompany(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoCompany.renameCompany(this.ctx.storage, userId, companyId, input)) }
  restoOutlets(userId: number, companyId: number) { return restoOutlet.listOutlets(this.sql, userId, companyId) }
  restoCreateOutlet(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoOutlet.createOutlet(this.ctx.storage, userId, companyId, input)) }
  restoUpdateOutlet(userId: number, companyId: number, outletId: number, input: unknown) { return this.#lock.write(() => restoOutlet.updateOutlet(this.ctx.storage, userId, companyId, outletId, input)) }
  restoMembers(userId: number, companyId: number) { return restoMembers.listMembers(this.sql, userId, companyId) }
  restoAddMember(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoMembers.addMember(this.ctx.storage, this.env.AUTH_PEPPER, userId, companyId, input)) }
  restoUpdateMember(userId: number, companyId: number, memberId: number, input: unknown) { return this.#lock.write(() => this.#revoked(restoMembers.updateMember(this.ctx.storage, userId, companyId, memberId, input), memberId)) }
  restoSetStaffRole(userId: number, companyId: number, memberId: number, outletId: number, input: unknown) { return this.#lock.write(() => this.#revoked(restoMembers.setStaffRole(this.ctx.storage, userId, companyId, memberId, outletId, input), memberId)) }
  restoOutlet(userId: number, outletId: number) { return restoOutlet.getOutlet(this.sql, userId, outletId) }
  restoUpdateReceipt(userId: number, outletId: number, input: unknown) { return this.#lock.write(() => restoOutlet.updateReceipt(this.ctx.storage, userId, outletId, input)) }
  restoStations(userId: number, outletId: number) { return restoSetup.listStations(this.sql, userId, outletId) }
  restoCreateStation(userId: number, outletId: number, input: unknown) { return this.#lock.write(() => restoSetup.createStation(this.ctx.storage, userId, outletId, input)) }
  restoUpdateStation(userId: number, outletId: number, stationId: number, input: unknown) { return this.#lock.write(() => restoSetup.updateStation(this.ctx.storage, userId, outletId, stationId, input)) }
  restoTables(userId: number, outletId: number) { return restoSetup.listTables(this.sql, userId, outletId) }
  restoCreateTable(userId: number, outletId: number, input: unknown) { return this.#lock.write(() => restoSetup.createTable(this.ctx.storage, userId, outletId, input)) }
  restoUpdateTable(userId: number, outletId: number, tableId: number, input: unknown) { return this.#lock.write(() => restoSetup.updateTable(this.ctx.storage, userId, outletId, tableId, input)) }
  restoStaff(userId: number, outletId: number) { return restoSetup.listStaff(this.sql, userId, outletId) }
  restoSetStations(userId: number, outletId: number, staffUserId: number, input: unknown) { return this.#lock.write(() => restoSetup.setStationAssignments(this.ctx.storage, userId, outletId, staffUserId, input)) }
  restoCategories(userId: number, companyId: number) { return restoCatalog.listCategories(this.sql, userId, companyId) }
  restoCreateCategory(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoCatalog.createCategory(this.ctx.storage, userId, companyId, input)) }
  restoUpdateCategory(userId: number, companyId: number, id: number, input: unknown) { return this.#lock.write(() => restoCatalog.updateCategory(this.ctx.storage, userId, companyId, id, input)) }
  restoCatalogModifiers(userId: number, companyId: number) { return restoCatalog.listModifiers(this.sql, userId, companyId) }
  restoCreateModifier(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoCatalog.createModifier(this.ctx.storage, userId, companyId, input)) }
  restoUpdateModifier(userId: number, companyId: number, id: number, input: unknown) { return this.#lock.write(() => restoCatalog.updateModifier(this.ctx.storage, userId, companyId, id, input)) }
  restoProducts(userId: number, companyId: number) { return restoCatalog.listProducts(this.sql, userId, companyId) }
  restoCreateProduct(userId: number, companyId: number, input: unknown) { return this.#lock.write(() => restoCatalog.createProduct(this.ctx.storage, userId, companyId, input)) }
  restoUpdateProduct(userId: number, companyId: number, productId: number, input: unknown) { return this.#lock.write(() => restoCatalog.updateProduct(this.ctx.storage, userId, companyId, productId, input)) }
  restoSetProductModifiers(userId: number, companyId: number, productId: number, input: unknown) { return this.#lock.write(() => restoCatalog.setProductModifiers(this.ctx.storage, userId, companyId, productId, input)) }
  restoMenu(userId: number, outletId: number) { return restoMenu.listMenu(this.sql, userId, outletId) }
  restoUpdateMenuEntry(userId: number, outletId: number, productId: number, input: unknown) { return this.#lock.write(() => restoMenu.updateMenuEntry(this.ctx.storage, userId, outletId, productId, input)) }
  restoOutletModifiers(userId: number, outletId: number) { return restoMenu.listOutletModifiers(this.sql, userId, outletId) }
  restoUpdateOutletModifier(userId: number, outletId: number, modifierId: number, input: unknown) { return this.#lock.write(() => restoMenu.updateOutletModifier(this.ctx.storage, userId, outletId, modifierId, input)) }
  restoBills(userId: number, outletId: number) { return restoBills.listBills(this.sql, userId, outletId) }
  restoCreateBill(userId: number, outletId: number, input: unknown) { return this.#lock.write(() => this.#done(restoBills.createBill(this.ctx.storage, userId, outletId, input))) }
  restoBill(userId: number, outletId: number, billId: number) { return restoBills.getBill(this.sql, userId, outletId, billId) }
  restoUpdateBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoBills.updateBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoCancelBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoBills.cancelBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoAddItem(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoItems.addItem(this.ctx.storage, userId, outletId, billId, input))) }
  restoEditItem(userId: number, outletId: number, billId: number, itemId: number, input: unknown) { return this.#lock.write(() => this.#done(restoItems.editItem(this.ctx.storage, userId, outletId, billId, itemId, input))) }
  restoCancelItem(userId: number, outletId: number, billId: number, itemId: number, input: unknown) { return this.#lock.write(() => this.#done(restoItems.cancelItem(this.ctx.storage, userId, outletId, billId, itemId, input))) }
  restoSubmitBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoFulfillment.submitBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoSplitBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoSplit.splitBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoItemStatus(userId: number, outletId: number, itemId: number, input: unknown) { return this.#lock.write(() => this.#done(restoFulfillment.changeStatus(this.ctx.storage, userId, outletId, itemId, input))) }
  restoKitchenQueue(userId: number, outletId: number, stationId: number | null) { return restoQueues.kitchenQueue(this.sql, userId, outletId, stationId) }
  restoCompanyReport(userId: number, companyId: number, query: restoReports.ReportQuery) { return restoReports.companyReport(this.sql, userId, companyId, query) }
  restoOutletReport(userId: number, outletId: number, query: restoReports.ReportQuery) { return restoReports.outletReport(this.sql, userId, outletId, query) }
  restoCompanyAudit(userId: number, companyId: number, query: { limit?: string; before?: string; outletId?: string }) { return restoReports.companyAudit(this.sql, userId, companyId, query) }
  restoOutletAudit(userId: number, outletId: number, query: { limit?: string; before?: string }) { return restoReports.outletAudit(this.sql, userId, outletId, query) }
  restoCanListen(userId: number, outletId: number) { return restoLive.canListen(this.sql, userId, outletId) }
  restoReadyList(userId: number, outletId: number) { return restoQueues.readyList(this.sql, userId, outletId) }
  restoSettleBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoSettlement.settleBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoReceipt(userId: number, outletId: number, billId: number) { return restoSettlement.getReceipt(this.sql, userId, outletId, billId) }
  restoCloseBill(userId: number, outletId: number, billId: number, input: unknown) { return this.#lock.write(() => this.#done(restoClosure.closeBill(this.ctx.storage, userId, outletId, billId, input))) }
  restoReleaseTable(userId: number, outletId: number, tableId: number, input: unknown) { return this.#lock.write(() => this.#done(restoClosure.releaseTable(this.ctx.storage, userId, outletId, tableId, input))) }
  restoOccupiedTables(userId: number, outletId: number) { return restoClosure.occupiedTables(this.sql, userId, outletId) }

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return this.#lock.write(() => notes.saveNote(this.sql, userId, input, id)) }
  deleteNote(userId: number, id: number) { return this.#lock.write(() => notes.deleteNote(this.sql, userId, id)) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }
  /** WebSocket upgrades only (live restaurant updates); everything else is RPC. Tags come from the Worker route that checked access. */
  override fetch(request: Request) { return restoLive.accept(this.ctx, request) }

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
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'listNotes', 'getNote', 'findPublishedNote', 'backupInfo',
    // Restaurant reads (src/features/resto).
    'restoMe', 'restoCompany', 'restoOutlets', 'restoMembers', 'restoOutlet', 'restoStations', 'restoTables', 'restoStaff', 'restoCategories', 'restoCatalogModifiers', 'restoProducts', 'restoMenu', 'restoOutletModifiers', 'restoBills', 'restoBill', 'restoKitchenQueue', 'restoCompanyReport', 'restoOutletReport', 'restoCompanyAudit', 'restoOutletAudit', 'restoCanListen', 'restoReadyList', 'restoReceipt', 'restoOccupiedTables',
    // WebSocket upgrade (live restaurant updates): accepts the socket, writes nothing.
    'fetch',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings', 'saveNote', 'deleteNote',
    // Restaurant writes (src/features/resto).
    'restoCreateCompany', 'restoRenameCompany', 'restoCreateOutlet', 'restoUpdateOutlet', 'restoAddMember', 'restoUpdateMember', 'restoSetStaffRole', 'restoUpdateReceipt', 'restoCreateStation', 'restoUpdateStation', 'restoCreateTable', 'restoUpdateTable', 'restoSetStations', 'restoCreateCategory', 'restoUpdateCategory', 'restoCreateModifier', 'restoUpdateModifier', 'restoCreateProduct', 'restoUpdateProduct', 'restoSetProductModifiers', 'restoUpdateMenuEntry', 'restoUpdateOutletModifier', 'restoCreateBill', 'restoUpdateBill', 'restoCancelBill', 'restoAddItem', 'restoEditItem', 'restoCancelItem', 'restoSubmitBill', 'restoSplitBill', 'restoItemStatus', 'restoSettleBill', 'restoCloseBill', 'restoReleaseTable',
    // Updates auth_attempts.
    'createBackupTicket'],
} as const

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(Db.prototype).filter(name => name !== 'constructor')

/** The write lock of a `Db` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => Db.lockOf(instance as Db)

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
