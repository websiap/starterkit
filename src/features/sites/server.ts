import type { RpcContext } from '@/server/plugin'
import { SITE_MESSAGES, type Actor, type EnrollInput, type PingResult, type RemoveResult, type Site, type SiteStatus } from './contract'
import { makeKeyPair, signingKey } from './keys'
import { callSite } from './remote'

// Runs inside the Db Durable Object. Only an admin sees sites; for anyone else every site answers like a missing one.
// `actor` null is the system itself (the check that follows an enrolment).

const SITE_COLUMNS = 'id, name, url, ajax_url, status, error, public_key, login_user, notes, last_sync_at, created_at'
const PING_TIMEOUT_MS = 20_000
const FORGET_TIMEOUT_MS = 10_000

const canManage = (actor: Actor | null) => actor === null || actor?.role === 'admin'
const now = () => new Date().toISOString()

/** Appends to the activity log. Keys, tokens, and login links never go in it (TC-04). */
export function logActivity(sql: SqlStorage, actor: Actor | null, site: Pick<Site, 'id' | 'name'> | null, action: string, result: string, target = '', detail = '') {
  sql.exec('INSERT INTO sit_activity (actor_name, site_id, site_name, action, target, result, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.name ?? 'Sistem', site?.id ?? null, site?.name ?? '', action, target, result, detail)
}

const findSite = (sql: SqlStorage, id: number) => sql.exec<Site>(`SELECT ${SITE_COLUMNS} FROM sit_sites WHERE id = ?`, id).toArray()[0] ?? null

export function listSites(sql: SqlStorage, actor: Actor): Site[] {
  if (!canManage(actor)) return []
  return sql.exec<Site>(`SELECT ${SITE_COLUMNS} FROM sit_sites ORDER BY name COLLATE NOCASE, id`).toArray()
}

export function getSite(sql: SqlStorage, actor: Actor, id: number): Site | null {
  return canManage(actor) ? findSite(sql, id) : null
}

/** Stores a connection code's hash (made in the Worker) with the key pair it will install, if any. */
function putEnrollment(sql: SqlStorage, siteId: number, tokenHash: string, expiresAt: string, keys: { publicKey: string; privateKeyEnc: string } | null) {
  sql.exec('DELETE FROM sit_enrollments WHERE expires_at <= ?', now())
  sql.exec(`INSERT INTO sit_enrollments (site_id, token_hash, expires_at, public_key, private_key_enc) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(site_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at,
      public_key = excluded.public_key, private_key_enc = excluded.private_key_enc`,
    siteId, tokenHash, expiresAt, keys?.publicKey ?? null, keys?.privateKeyEnc ?? null)
}

/** A new site waiting for its connector, with a fresh key pair and connection code. Null for anyone but an admin. */
export async function createSite(sql: SqlStorage, settingsKey: unknown, actor: Actor, name: string, tokenHash: string, expiresAt: string): Promise<Site | null> {
  if (!canManage(actor)) return null
  const keys = await makeKeyPair(settingsKey)
  const site = sql.exec<Site>(`INSERT INTO sit_sites (name, public_key, private_key_enc) VALUES (?, ?, ?) RETURNING ${SITE_COLUMNS}`,
    name, keys.publicKey, keys.privateKeyEnc).one()
  putEnrollment(sql, site.id, tokenHash, expiresAt, null)
  logActivity(sql, actor, site, 'Tambah situs', 'berhasil')
  return site
}

/**
 * Hubungkan ulang: a new key pair and code for the same site, its history kept. The site keeps its current key until
 * the connector enrols with the new code. Returns the public key the code carries.
 */
export async function newCode(sql: SqlStorage, settingsKey: unknown, actor: Actor, id: number, tokenHash: string, expiresAt: string): Promise<{ site: Site; publicKey: string } | null> {
  if (!canManage(actor)) return null
  const keys = await makeKeyPair(settingsKey)
  const site = findSite(sql, id)
  if (!site) return null
  putEnrollment(sql, id, tokenHash, expiresAt, keys)
  logActivity(sql, actor, site, 'Hubungkan ulang', 'berhasil')
  return { site, publicKey: keys.publicKey }
}

/**
 * A connector trades its one-time code for the connection: the site gets the addresses it reported, and the key the
 * code carried. The code then stops working. Whether the site answers is checked next (`pingSite`).
 */
export function enrollSite(sql: SqlStorage, tokenHash: string, input: EnrollInput): { site: Site } | { error: string; status: 400 | 409 } {
  const enrollment = sql.exec<{ site_id: number; public_key: string | null; private_key_enc: string | null }>(
    'SELECT site_id, public_key, private_key_enc FROM sit_enrollments WHERE token_hash = ? AND site_id = ? AND expires_at > ?',
    tokenHash, input.site, now()).toArray()[0]
  if (!enrollment) return { error: SITE_MESSAGES.badCode, status: 400 }
  const taken = sql.exec('SELECT 1 FROM sit_sites WHERE url = ? AND id != ?', input.home_url, input.site).toArray().length
  if (taken) return { error: SITE_MESSAGES.alreadyConnected, status: 409 }
  sql.exec('DELETE FROM sit_enrollments WHERE site_id = ?', input.site)
  const site = sql.exec<Site>(`UPDATE sit_sites SET url = ?, ajax_url = ?, login_user = coalesce(login_user, ?),
      public_key = coalesce(?, public_key), private_key_enc = coalesce(?, private_key_enc),
      status = CASE status WHEN 'paused' THEN 'paused' ELSE 'pending' END, error = NULL
    WHERE id = ? RETURNING ${SITE_COLUMNS}`,
    input.home_url, input.ajax_url, input.user, enrollment.public_key, enrollment.private_key_enc, input.site).one()
  return { site }
}

type KeyRow = Site & { private_key_enc: string }

/**
 * A site with its encrypted key, for a `steps` method. Read as the method's first step under the lock (`ctx.write`):
 * a steps method waits for a running backup before it looks at its arguments, like a `write` method.
 */
function keyRow(sql: SqlStorage, actor: Actor | null, id: number): KeyRow | null {
  if (!canManage(actor)) return null
  return sql.exec<KeyRow>(`SELECT ${SITE_COLUMNS}, private_key_enc FROM sit_sites WHERE id = ?`, id).toArray()[0] ?? null
}

/** Sends a signed `ping`; only an answer makes the site `connected` (a paused site stays paused). Logged as `logAs`. */
export async function pingSite(ctx: RpcContext, actor: Actor | null, id: number, logAs: string): Promise<PingResult | null> {
  const row = await ctx.write(() => keyRow(ctx.sql, actor, id))
  if (!row) return null
  const { private_key_enc: _, ...site } = row
  if (!row.ajax_url) return { ok: false, site, error: SITE_MESSAGES.notEnrolled }

  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const result = await callSite(row.ajax_url, id, key, 'ping', {}, PING_TIMEOUT_MS)

  return ctx.write(() => {
    // Only if the site still has the key that was used: a reconnection in between is not overwritten.
    const status: SiteStatus = result.ok ? 'connected' : 'error'
    const updated = ctx.sql.exec<Site>(`UPDATE sit_sites SET status = CASE status WHEN 'paused' THEN 'paused' ELSE ? END, error = ?
      WHERE id = ? AND public_key = ? RETURNING ${SITE_COLUMNS}`, status, result.ok ? null : result.error, id, row.public_key).toArray()[0]
    if (!updated) return null
    logActivity(ctx.sql, actor, updated, logAs, result.ok ? 'berhasil' : 'gagal', updated.url ?? '', result.ok ? '' : result.error)
    return result.ok ? { ok: true, site: updated } : { ok: false, site: updated, error: result.error }
  })
}

/**
 * Removes a site. When it was connected, the connector is first told to forget its key; the site is removed either
 * way, and the result says which happened (TC-08). Its activity stays.
 */
export async function removeSite(ctx: RpcContext, actor: Actor, id: number): Promise<RemoveResult | null> {
  const row = await ctx.write(() => keyRow(ctx.sql, actor, id))
  if (!row) return null
  let forgotten = false
  if (row.ajax_url) {
    const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
    forgotten = (await callSite(row.ajax_url, id, key, 'forget', {}, FORGET_TIMEOUT_MS)).ok
  }
  return ctx.write(() => {
    const removed = ctx.sql.exec<Site>('DELETE FROM sit_sites WHERE id = ? RETURNING id, name', id).toArray()[0]
    if (!removed) return null
    logActivity(ctx.sql, actor, removed, 'Hapus situs', 'berhasil', row.url ?? '',
      forgotten ? 'Connector menghapus kuncinya.' : row.ajax_url ? 'Connector tidak bisa dihubungi; kuncinya tetap ada di situs.' : '')
    return { removed: true, forgotten }
  })
}
