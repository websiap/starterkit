import type { RpcContext } from '@/server/plugin'
import { parseUserChange, parseWpUsers, SITE_MESSAGES, type ActivityAction, type Actor, type NewUser, type UserChange, type UsersQuery, type WpUsers } from './contract'
import { liveCall, logLive, UNKNOWN_HINTS } from './live'

// Pengguna (SPEC section 10): a site's WordPress users, read from the site when the page asks and never kept here. Each call is a
// signed command the person waits for (live.ts). The connector refuses to delete or demote the last administrator (TC-29); the
// dashboard does not second-guess it from a snapshot that may be hours old.

const LIST_TIMEOUT_MS = 30_000
/** Adding a user sends WordPress's email, which can wait for the site's mail server. */
const CHANGE_TIMEOUT_MS = 45_000

/** A page of the site's users, with the roles it has. Not logged. */
export async function listWpUsers(ctx: RpcContext, actor: Actor, id: number, query: UsersQuery): Promise<WpUsers | { error: string } | null> {
  const live = await liveCall(ctx, actor, id, 'users', query, LIST_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  if (!live.result.ok) return { error: live.result.error }
  return parseWpUsers(live.result.body) ?? { error: SITE_MESSAGES.badState }
}

/**
 * One change of a user, logged with the login the site answers (the id when it refuses). The administrators the site lists after
 * it replace those in the stored snapshot, so the choice of the WP Admin user is right at once.
 */
async function changeUser(ctx: RpcContext, actor: Actor, id: number, command: string, args: Record<string, unknown>, action: ActivityAction,
  note: (change: UserChange) => string): Promise<UserChange | { error: string } | null> {
  const live = await liveCall(ctx, actor, id, command, args, CHANGE_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  const { site, result } = live
  const answer = result.ok ? parseUserChange(result.body) : null
  const error = !result.ok ? result.error : answer ? null : SITE_MESSAGES.badState
  return ctx.write(() => {
    logLive(ctx.sql, actor, site, action, result, error, answer?.login ?? (typeof args.login === 'string' ? args.login : `#${args.id}`), UNKNOWN_HINTS.list, answer ? note(answer) : '')
    if (!answer) return { error: error ?? SITE_MESSAGES.badState }
    if (answer.admins) ctx.sql.exec("UPDATE sit_snapshots SET data = json_set(data, '$.admins', json(?)) WHERE site_id = ?", JSON.stringify(answer.admins), site.id)
    return { id: answer.id, login: answer.login, mailed: answer.mailed, reassigned_to: answer.reassigned_to }
  })
}

/** Tambah pengguna: WordPress emails the new user a link to choose their password; when it could not, the entry says so. */
export const addWpUser = (ctx: RpcContext, actor: Actor, id: number, input: NewUser) =>
  changeUser(ctx, actor, id, 'user_add', input, 'Tambah pengguna WP', change => `Peran: ${input.role}.${change.mailed ? '' : ' Email untuk memilih kata sandi tidak terkirim.'}`)

/** Ubah peran: the user's one role from now on. */
export const setWpUserRole = (ctx: RpcContext, actor: Actor, id: number, userId: number, role: string) =>
  changeUser(ctx, actor, id, 'user_role', { id: userId, role }, 'Ubah peran pengguna WP', () => `Peran: ${role}.`)

/** Hapus pengguna: every post of the user goes to `reassign`, another user of the site. */
export const deleteWpUser = (ctx: RpcContext, actor: Actor, id: number, userId: number, reassign: number) =>
  changeUser(ctx, actor, id, 'user_delete', { id: userId, reassign }, 'Hapus pengguna WP', change => change.reassigned_to ? `Konten dipindahkan ke ${change.reassigned_to}.` : '')
