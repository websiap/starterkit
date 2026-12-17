import type { RpcContext } from '@/server/plugin'
import { SITE_MESSAGES, type Actor, type EnrollInput, type RemoveResult, type Site, type SiteStatus } from './contract'
import { enqueueJob, JOB_MESSAGES, pendingJob, runQueue, type JobKind, type JobOutcome, type JobRow } from './jobs'
import { makeKeyPair, signingKey } from './keys'
import { callSite } from './remote'

// Runs inside the Db Durable Object. Only an admin sees sites; for anyone else every site answers like a missing one.
// `actor` null is the system itself (the check that follows an enrolment).

const SITE_COLUMNS = 'id, name, url, ajax_url, status, error, public_key, login_user, notes, last_sync_at, created_at'
// `busy`: a job of the site is queued or running, so pages look again until it is done.
const SITE_SELECT = `SELECT ${SITE_COLUMNS}, EXISTS (SELECT 1 FROM sit_jobs j WHERE j.site_id = sit_sites.id
  AND j.status IN ('queued', 'running')) AS busy FROM sit_sites`
/** A check, not a change: a dead site should not keep the dialog waiting for the 120 seconds a change may take. */
const PING_TIMEOUT_MS = 20_000
const FORGET_TIMEOUT_MS = 10_000
/** How long the connector needs, after the enrolment's answer, to store the key it was given. */
const ENROLL_PING_DELAY_MS = 3_000

const canManage = (actor: Actor | null) => actor === null || actor?.role === 'admin'
const now = () => new Date().toISOString()

/** Appends to the activity log. Keys, tokens, and login links never go in it (TC-04). */
export function logActivity(sql: SqlStorage, actor: Pick<Actor, 'name'> | null, site: Pick<Site, 'id' | 'name'> | null, action: string, result: string, target = '', detail = '') {
  sql.exec('INSERT INTO sit_activity (actor_name, site_id, site_name, action, target, result, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.name ?? 'Sistem', site?.id ?? null, site?.name ?? '', action, target, result, detail)
}

const asSite = (row: Omit<Site, 'busy'> & { busy: number }): Site => ({ ...row, busy: !!row.busy })
const findSite = (sql: SqlStorage, id: number) => sql.exec<Omit<Site, 'busy'> & { busy: number }>(`${SITE_SELECT} WHERE id = ?`, id).toArray().map(asSite)[0] ?? null

export function listSites(sql: SqlStorage, actor: Actor): Site[] {
  if (!canManage(actor)) return []
  return sql.exec<Omit<Site, 'busy'> & { busy: number }>(`${SITE_SELECT} ORDER BY name COLLATE NOCASE, id`).toArray().map(asSite)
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
  const { id } = sql.exec<{ id: number }>('INSERT INTO sit_sites (name, public_key, private_key_enc) VALUES (?, ?, ?) RETURNING id',
    name, keys.publicKey, keys.privateKeyEnc).one()
  putEnrollment(sql, id, tokenHash, expiresAt, null)
  const site = findSite(sql, id)!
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
 * code carried. The code then stops working. A ping job checks, a moment later, whether the site answers.
 */
export function enrollSite(sql: SqlStorage, storage: DurableObjectStorage, tokenHash: string, input: EnrollInput): { site: Site } | { error: string; status: 400 | 409 } {
  const enrollment = sql.exec<{ site_id: number; public_key: string | null; private_key_enc: string | null }>(
    'SELECT site_id, public_key, private_key_enc FROM sit_enrollments WHERE token_hash = ? AND site_id = ? AND expires_at > ?',
    tokenHash, input.site, now()).toArray()[0]
  if (!enrollment) return { error: SITE_MESSAGES.badCode, status: 400 }
  const taken = sql.exec('SELECT 1 FROM sit_sites WHERE url = ? AND id != ?', input.home_url, input.site).toArray().length
  if (taken) return { error: SITE_MESSAGES.alreadyConnected, status: 409 }
  sql.exec('DELETE FROM sit_enrollments WHERE site_id = ?', input.site)
  sql.exec(`UPDATE sit_sites SET url = ?, ajax_url = ?, login_user = coalesce(login_user, ?),
      public_key = coalesce(?, public_key), private_key_enc = coalesce(?, private_key_enc),
      status = CASE status WHEN 'paused' THEN 'paused' ELSE 'pending' END, error = NULL
    WHERE id = ?`,
    input.home_url, input.ajax_url, input.user, enrollment.public_key, enrollment.private_key_enc, input.site)
  enqueueJob(sql, storage, { siteId: input.site, kind: 'ping', payload: { log_as: 'Hubungkan' }, runAt: Date.now() + ENROLL_PING_DELAY_MS })
  return { site: findSite(sql, input.site)! }
}

/**
 * Coba lagi: queues a ping, or answers with the one already waiting. A paused site gets no jobs. Null for a site the
 * actor may not see (TC-19).
 */
export function checkSite(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, id: number): { job: number } | { error: string } | null {
  const site = getSite(sql, actor, id)
  if (!site) return null
  if (site.status === 'paused') return { error: SITE_MESSAGES.paused }
  if (!site.ajax_url) return { error: SITE_MESSAGES.notEnrolled }
  const job = pendingJob(sql, id, 'ping')
    ?? enqueueJob(sql, storage, { siteId: id, kind: 'ping', payload: { log_as: 'Periksa koneksi', actor: actor.name }, createdBy: actor.id })
  return { job }
}

type KeyRow = Omit<Site, 'busy'> & { private_key_enc: string }

/**
 * A site with its encrypted key, for a `steps` method. Read as the method's first step under the lock (`ctx.write`):
 * a steps method waits for a running backup before it looks at its arguments, like a `write` method.
 */
function keyRow(sql: SqlStorage, actor: Actor | null, id: number): KeyRow | null {
  if (!canManage(actor)) return null
  return sql.exec<KeyRow>(`SELECT ${SITE_COLUMNS}, private_key_enc FROM sit_sites WHERE id = ?`, id).toArray()[0] ?? null
}

/**
 * A `ping` job: a signed ping, whose answer alone makes the site `connected` (a paused site stays paused). Logged as
 * the payload's `log_as`, by its `actor` (the system when there is none).
 */
async function pingJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as { log_as?: string; actor?: string }
  const row = await ctx.write(() => keyRow(ctx.sql, null, job.site_id))
  if (!row?.ajax_url) return { status: 'failed', result: { error: row ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound } }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const result = await callSite(row.ajax_url, job.site_id, key, 'ping', {}, PING_TIMEOUT_MS)
  return ctx.write(() => {
    recordPing(ctx.sql, job.site_id, row.public_key, result.ok ? null : result.error, payload)
    return result.ok ? { status: 'done', result: result.body } : { status: 'failed', result: { error: result.error } }
  })
}

/** A ping's answer, kept only if the site still has the key that was used: a reconnection in between wins. */
function recordPing(sql: SqlStorage, id: number, publicKey: string, error: string | null, payload: { log_as?: string; actor?: string }) {
  const status: SiteStatus = error ? 'error' : 'connected'
  const updated = sql.exec<{ id: number; name: string; url: string | null }>(`UPDATE sit_sites SET status = CASE status WHEN 'paused' THEN 'paused' ELSE ? END, error = ?
    WHERE id = ? AND public_key = ? RETURNING id, name, url`, status, error, id, publicKey).toArray()[0]
  if (!updated) return
  logActivity(sql, payload.actor ? { name: payload.actor } : null, updated, payload.log_as ?? 'Periksa koneksi',
    error ? 'gagal' : 'berhasil', updated.url ?? '', error ?? '')
}

/** What the queue runs (jobs.ts). Later steps add sync and the updates. */
const KINDS: Record<string, JobKind> = {
  ping: {
    requests: 1,
    changes: false,
    run: pingJob,
    timedOut: (sql, job) => {
      const site = sql.exec<{ public_key: string }>('SELECT public_key FROM sit_sites WHERE id = ?', job.site_id).toArray()[0]
      if (site) recordPing(sql, job.site_id, site.public_key, JOB_MESSAGES.stale, JSON.parse(job.payload))
    },
  },
}

/** The Db alarm. */
export const runAlarm = (ctx: RpcContext) => runQueue(ctx, KINDS)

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
    const removed = ctx.sql.exec<{ id: number; name: string }>('DELETE FROM sit_sites WHERE id = ? RETURNING id, name', id).toArray()[0]
    if (!removed) return null
    logActivity(ctx.sql, actor, removed, 'Hapus situs', 'berhasil', row.url ?? '',
      forgotten ? 'Connector menghapus kuncinya.' : row.ajax_url ? 'Connector tidak bisa dihubungi; kuncinya tetap ada di situs.' : '')
    return { removed: true, forgotten }
  })
}
