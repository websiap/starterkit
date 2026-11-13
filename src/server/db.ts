import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as notes from '@/features/notes/server'
import * as settings from '@/features/settings/server'
import type { NoteInput } from '@/features/notes/contract'
import * as posts from '@/features/posts/server'
import * as categories from '@/features/categories/server'
import * as pages from '@/features/pages/server'
import type { PostInput } from '@/features/posts/contract'
import type { Category } from '@/features/categories/contract'
import type { PageInput } from '@/features/pages/contract'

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

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return this.#lock.write(() => notes.saveNote(this.sql, userId, input, id)) }
  deleteNote(userId: number, id: number) { return this.#lock.write(() => notes.deleteNote(this.sql, userId, id)) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }

  backupInfo(token: string | null) { return backup.backupInfo(this.ctx.storage, token) }
  createBackupTicket(token: string | null, password: unknown) { return this.#lock.write(() => backup.createBackupTicket(this.ctx.storage, this.env.AUTH_PEPPER, this.#tickets, token, password)) }
  /** Takes the write lock as the backup; not wrapped in `write`. */
  startBackup(token: string | null, ticket: unknown, mode?: BackupMode) { return backup.startBackup(this.ctx.storage, this.#lock, this.#tickets, token, ticket, mode) }

  // Ruang CMS
  listPosts(search: string) { return posts.listPosts(this.sql, search) }
  getPost(id: number) { return posts.getPost(this.sql, id) }
  postStats() { return posts.postStats(this.sql) }
  listPublishedPosts() { return posts.listPublishedPosts(this.sql) }
  findPublishedPost(slug: string) { return posts.findPublishedPost(this.sql, slug) }
  savePost(input: PostInput, id?: number) { return this.#lock.write(() => posts.savePost(this.sql, input, id)) }
  deletePost(id: number) { return this.#lock.write(() => posts.deletePost(this.sql, id)) }
  listCategories() { return categories.listCategories(this.sql) }
  saveCategory(input: Pick<Category, 'name' | 'slug'>, id?: number) { return this.#lock.write(() => categories.saveCategory(this.sql, input, id)) }
  deleteCategory(id: number) { return this.#lock.write(() => categories.deleteCategory(this.sql, id)) }
  listPages() { return pages.listPages(this.sql) }
  findPublishedPage(path: string) { return pages.findPublishedPage(this.sql, path) }
  savePage(input: PageInput, id?: number) { return this.#lock.write(() => pages.savePage(this.sql, input, id)) }
  deletePage(id: number) { return this.#lock.write(() => pages.deletePage(this.sql, id)) }
}

/**
 * Every RPC method of the class above, by kind. A project adds its own methods here; the backup tests
 * read this list, so they never need editing.
 */
export const METHOD_KINDS = {
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'listNotes', 'getNote', 'findPublishedNote', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup',
    // Ruang CMS
    'listPosts', 'getPost', 'postStats', 'listPublishedPosts', 'findPublishedPost', 'listCategories', 'listPages', 'findPublishedPage'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings', 'saveNote', 'deleteNote',
    // Updates auth_attempts.
    'createBackupTicket',
    // Ruang CMS
    'savePost', 'deletePost', 'saveCategory', 'deleteCategory', 'savePage', 'deletePage'],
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
