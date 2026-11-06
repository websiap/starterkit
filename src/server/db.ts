import { DurableObject } from 'cloudflare:workers'
import { migrations } from './migrations'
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
    this.sql.exec('CREATE TABLE IF NOT EXISTS _meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)')
    const version = this.sql.exec<{ v: number }>("SELECT v FROM _meta WHERE k = 'schema_version'").toArray()[0]?.v ?? 0
    if (version > migrations.length) throw new Error('Database schema is newer than this Worker.')
    if (version < migrations.length) {
      ctx.storage.transactionSync(() => {
        for (let i = version; i < migrations.length; i++) this.sql.exec(migrations[i]!)
        this.sql.exec("INSERT OR REPLACE INTO _meta (k, v) VALUES ('schema_version', ?)", migrations.length)
      })
    }
  }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return auth.register(this.ctx.storage, username, password, clientKey) }
  login(username: unknown, password: unknown, clientKey: unknown) { return auth.login(this.ctx.storage, username, password, clientKey) }
  logout(token: string | null) { return auth.logout(this.ctx.storage, token) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return auth.changePassword(this.ctx.storage, token, currentPassword, newPassword) }
  listUsers(token: string | null) { return auth.listUsers(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return auth.createUser(this.ctx.storage, token, input) }
  updateUser(token: string | null, id: unknown, input: unknown) { return auth.updateUser(this.ctx.storage, token, id, input) }
  recoverAdmin(username: unknown, password: unknown) { return auth.recoverAdmin(this.ctx.storage, username, password) }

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
