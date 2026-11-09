import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as auth from '@/features/auth/server'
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
 */
export class RuangCmsDb extends DurableObject<Cloudflare.Env> {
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

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return notes.saveNote(this.sql, userId, input, id) }
  deleteNote(userId: number, id: number) { return notes.deleteNote(this.sql, userId, id) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }

  // Ruang CMS
  listPosts(search: string) { return posts.listPosts(this.sql, search) }
  getPost(id: number) { return posts.getPost(this.sql, id) }
  postStats() { return posts.postStats(this.sql) }
  listPublishedPosts() { return posts.listPublishedPosts(this.sql) }
  findPublishedPost(slug: string) { return posts.findPublishedPost(this.sql, slug) }
  savePost(input: PostInput, id?: number) { return posts.savePost(this.sql, input, id) }
  deletePost(id: number) { return posts.deletePost(this.sql, id) }
  listCategories() { return categories.listCategories(this.sql) }
  saveCategory(input: Pick<Category, 'name' | 'slug'>, id?: number) { return categories.saveCategory(this.sql, input, id) }
  deleteCategory(id: number) { return categories.deleteCategory(this.sql, id) }
  listPages() { return pages.listPages(this.sql) }
  findPublishedPage(path: string) { return pages.findPublishedPage(this.sql, path) }
  savePage(input: PageInput, id?: number) { return pages.savePage(this.sql, input, id) }
  deletePage(id: number) { return pages.deletePage(this.sql, id) }
}

/**
 * The only place that chooses a RuangCmsDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
