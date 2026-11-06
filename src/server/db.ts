import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as posts from '../features/posts/server'
import * as categories from '../features/categories/server'
import * as auth from '../features/auth/server'
import type { PostInput } from '../features/posts/contract'
import type { Category } from '../features/categories/contract'
import * as pages from '../features/pages/server'
import type { PageInput } from '../features/pages/contract'

// ponytail: one CMS fits one SQLite object; shard by site only when hosting multiple sites.
export class Db extends DurableObject {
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
  listUsers(token: string | null) { return auth.listUsers(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input) }
  updateUser(token: string | null, id: unknown, input: unknown) { return auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input) }
  recoverAdmin(username: unknown, password: unknown) { return auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password) }

  listPosts() { return posts.listPosts(this.sql) }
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

export function database(env: { DB: DurableObjectNamespace<Db> }) {
  return env.DB.get(env.DB.idFromName('main'))
}
