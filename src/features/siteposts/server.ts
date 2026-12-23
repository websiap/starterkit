import type { RpcContext } from '@/server/plugin'
import { LOCALE } from '@/locale'
import { postsSupported, SITE_LIMITS, SITE_MESSAGES, type ActivityAction, type Actor } from '@/features/sites/contract'
import { liveCall, logLive, UNKNOWN_HINTS } from '@/features/sites/live'
import { keyRow, storedSnapshot } from '@/features/sites/store'
import { restoreActive } from '@/features/sitebackup/restore'
import {
  parsePostAnswers, parsePostCategories, parsePostList, POST_MESSAGES, POST_STATUSES, wallTime,
  type Post, type PostAnswer, type PostCategory, type PostChange, type PostList, type PostOp, type PostResult, type PostsQuery,
} from './contract'

// Pos & halaman (SPEC section 14): a site's posts and pages, read from the site when the page asks and never kept here. Each call is
// a signed command the person waits for (sites/live.ts), done on the site as its login user. The connector decides what may be
// changed (permissions, the editor's lock, a post changed since it was read); the dashboard only words its answer.

const LIST_TIMEOUT_MS = 30_000
/** The connector starts no new post after about 20 seconds; the last one's plugins may take a while. */
const CHANGE_TIMEOUT_MS = 60_000

/**
 * One command about posts, as the site's login user: refused here, without calling the site, when it could not work. `args` is
 * read only after the lock was taken once: a `steps` method waits for a running backup before it looks at its arguments.
 */
async function postCall(ctx: RpcContext, actor: Actor, id: number, action: string, args: () => Record<string, unknown>, timeoutMs: number) {
  const ready = await ctx.write((): { user: string } | { error: string } | null => {
    const site = keyRow(ctx.sql, actor, id)
    if (!site) return null
    if (site.status === 'paused') return { error: SITE_MESSAGES.paused }
    if (site.status !== 'connected') return { error: SITE_MESSAGES.notConnected }
    const snapshot = storedSnapshot(ctx.sql, id)?.snapshot
    if (!snapshot || !postsSupported(snapshot)) return { error: SITE_MESSAGES.postsOld }
    if (!site.login_user) return { error: SITE_MESSAGES.noLoginUser }
    return restoreActive(ctx.sql, id) ? { error: POST_MESSAGES.restoring } : { user: site.login_user }
  })
  if (!ready || 'error' in ready) return ready
  return liveCall(ctx, actor, id, action, { user: ready.user, ...args() }, timeoutMs)
}

/** A page of the site's posts and pages. Not logged. */
export async function listPosts(ctx: RpcContext, actor: Actor, id: number, query: PostsQuery): Promise<PostList | { error: string } | null> {
  const live = await postCall(ctx, actor, id, 'posts', () => query, LIST_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  if (!live.result.ok) return { error: live.result.error }
  return parsePostList(live.result.body) ?? { error: SITE_MESSAGES.badState }
}

/** The site's categories whose name holds `search`, at most 50. Not logged. */
export async function listCategories(ctx: RpcContext, actor: Actor, id: number, search: string): Promise<{ categories: PostCategory[] } | { error: string } | null> {
  const live = await postCall(ctx, actor, id, 'post_terms', () => ({ search }), LIST_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  if (!live.result.ok) return { error: live.result.error }
  const categories = parsePostCategories(live.result.body)
  return categories ? { categories } : { error: SITE_MESSAGES.badState }
}

const ACTIONS: Record<PostOp, ActivityAction> = {
  edit: 'Ubah pos', add_category: 'Ubah pos', schedule: 'Jadwalkan pos', trash: 'Pindahkan pos ke sampah', restore: 'Kembalikan pos', delete: 'Hapus pos permanen',
}

/** What changed, for the activity log: "Status: Draf menjadi Terbit." */
function changes(change: PostChange, from: PostAnswer['from'], post: Post | null): string {
  if (!post || change.op === 'trash' || change.op === 'delete') return ''
  const parts = [
    from && change.op === 'edit' && change.title !== undefined && from.title !== post.title && `Judul: ${from.title || '-'} menjadi ${post.title}.`,
    from && change.op === 'edit' && change.slug !== undefined && from.slug !== post.slug && `Slug: ${from.slug || '-'} menjadi ${post.slug}.`,
    from && from.status !== post.status && `Status: ${POST_STATUSES[from.status]} menjadi ${POST_STATUSES[post.status]}.`,
    change.op === 'schedule' && `Waktu: ${wallTime(post.date, LOCALE)} di jam situs.`,
    (change.op === 'add_category' || (change.op === 'edit' && change.categories)) && `Kategori: ${post.categories.map(term => term.name).join(', ')}.`,
  ]
  return parts.filter(Boolean).join(' ').slice(0, 1000)
}

/**
 * Changes 1 to 20 posts with one command, and logs each post on its own with its title (`#id` when it has none). A post the
 * connector had no time for was not touched and is not logged. Without an answer every post is logged "tidak diketahui".
 */
export async function changePosts(ctx: RpcContext, actor: Actor, id: number, change: PostChange): Promise<{ results: PostResult[] } | { error: string } | null> {
  const live = await postCall(ctx, actor, id, 'post_change', () => ({ ...change, items: change.items.map(({ id, rev }) => ({ id, rev })) }), CHANGE_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  const { site, result } = live
  const { items } = change
  const answers = result.ok ? parsePostAnswers(result.body, items, change.op) : null
  const error = !result.ok ? result.error : answers ? null : SITE_MESSAGES.badState
  const target = (title: string, postId: number) => title.slice(0, SITE_LIMITS.component) || `#${postId}`
  return ctx.write(() => {
    if (!answers) {
      for (const item of items) logLive(ctx.sql, actor, site, ACTIONS[change.op], result, error, target(item.title, item.id), UNKNOWN_HINTS.list)
      return { error: error ?? SITE_MESSAGES.badState }
    }
    for (const { result: post, from } of answers) {
      if (!post.ok && !post.done) continue
      // The site answered for this post, so a refusal is certain.
      logLive(ctx.sql, actor, site, ACTIONS[change.op], post.ok ? result : { ok: false, error: post.error }, post.ok ? null : post.error,
        target(post.title, post.id), UNKNOWN_HINTS.list, post.ok ? changes(change, from, post.post) : '')
    }
    return { results: answers.map(answer => answer.result) }
  })
}
