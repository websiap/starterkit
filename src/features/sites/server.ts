import type { RpcContext } from '@/server/plugin'
import {
  ACTIVITY_PAGE, CONNECTOR, homeBrokeAfter, manageAction, manageApplied, manageRefusal, markUpdates, parseSnapshot, RETENTION_DAYS, SITE_MESSAGES, updateAction, updateApplied, updateKey, updatesOf, withPrevious,
  type ActivityAction, type ActivityEntry, type ActivityFilter, type ActivityPage, type ActivityRecord, type Actor, type AvailableUpdate, type Batch, type BatchItem, type BatchResult, type BatchSite, type BatchSummary, type EnrollInput,
  type Ignore, type IgnoreItem, type IgnoreResult, type LoginResult, type ManageItem, type RemoveResult, type Site, type SiteStatus, type Snapshot, type SyncResult, type Update, type UpdateItem, type UpdateKind,
} from './contract'
import { cancelQueued, enqueueJob, JOB_MESSAGES, pendingJob, runQueue, type JobKind, type JobOutcome, type JobRow } from './jobs'
import { makeKeyPair, signingKey } from './keys'
import { callSite, checkHome } from './remote'
import { runMonitor } from '@/features/monitor/server'
import { storeComponents } from '@/features/monitor/vulns'
import { deliverAlerts, raiseAlert } from '@/features/alerts/server'

// Runs inside the Db Durable Object. Only an admin sees sites; for anyone else every site answers like a missing one.
// `actor` null is the system itself (the jobs that follow an enrolment).

const SITE_COLUMNS = 'id, name, url, ajax_url, status, error, public_key, login_user, notes, last_sync_at, created_at'
// `busy`: a job of the site is queued or running, so pages look again until it is done. The versions and the number
// of updates come from the last sync's snapshot (`updates`, the ones not ignored, is counted when it is stored).
const SITE_SELECT = `SELECT ${SITE_COLUMNS},
    EXISTS (SELECT 1 FROM sit_jobs j WHERE j.site_id = sit_sites.id AND j.status IN ('queued', 'running')) AS busy,
    json_extract(sn.data, '$.wp') AS wp, json_extract(sn.data, '$.php') AS php, json_extract(sn.data, '$.updates') AS updates,
    (SELECT json_group_array(t.name) FROM sit_site_tags st JOIN sit_tags t ON t.id = st.tag_id WHERE st.site_id = sit_sites.id) AS tags
  FROM sit_sites LEFT JOIN sit_snapshots sn ON sn.site_id = sit_sites.id`
/** A check, not a change: a dead site should not keep the dialog waiting for the 120 seconds a change may take. */
const PING_TIMEOUT_MS = 20_000
const SYNC_TIMEOUT_MS = 120_000
const FORGET_TIMEOUT_MS = 10_000
const LOGIN_TIMEOUT_MS = 20_000
/** How long the connector needs, after the enrolment's answer, to store the key it was given. */
const ENROLL_PING_DELAY_MS = 3_000

const canManage = (actor: Actor | null) => actor === null || actor?.role === 'admin'
const now = () => new Date().toISOString()

/** Appends to the activity log. Keys, tokens, and login links never go in it (TC-04). */
export function logActivity(sql: SqlStorage, actor: Pick<Actor, 'name'> | null, site: Pick<Site, 'id' | 'name'> | null, action: ActivityAction, result: string, target = '', detail = '') {
  sql.exec('INSERT INTO sit_activity (actor_name, site_id, site_name, action, target, result, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.name ?? 'Sistem', site?.id ?? null, site?.name ?? '', action, target, result, detail)
}

type SiteRecord = Omit<Site, 'busy' | 'tags'> & { busy: number; tags: string }
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
const asSite = (row: SiteRecord): Site => ({ ...row, busy: !!row.busy, tags: (JSON.parse(row.tags) as string[]).sort(byName) })
const findSite = (sql: SqlStorage, id: number) => sql.exec<SiteRecord>(`${SITE_SELECT} WHERE id = ?`, id).toArray().map(asSite)[0] ?? null

/** The list reads stored data only; it never contacts a site (TC-11). */
export function listSites(sql: SqlStorage, actor: Actor): Site[] {
  if (!canManage(actor)) return []
  return sql.exec<SiteRecord>(`${SITE_SELECT} ORDER BY name COLLATE NOCASE, id`).toArray().map(asSite)
}

export function getSite(sql: SqlStorage, actor: Actor, id: number): Site | null {
  return canManage(actor) ? findSite(sql, id) : null
}

/** A site's stored snapshot and when it was made, without the counts kept beside it. Null before the first sync. */
function storedSnapshot(sql: SqlStorage, id: number): { snapshot: Snapshot; synced_at: string } | null {
  const row = sql.exec<{ data: string; synced_at: string }>('SELECT data, synced_at FROM sit_snapshots WHERE site_id = ?', id).toArray()[0]
  if (!row) return null
  const { updates: _updates, ignored: _ignored, ...snapshot } = JSON.parse(row.data) as Snapshot & { updates: number; ignored: number }
  return { snapshot, synced_at: row.synced_at }
}

/** The last sync's snapshot, null before the first. */
export function getSnapshot(sql: SqlStorage, actor: Actor, id: number): { snapshot: Snapshot | null; synced_at: string | null } | null {
  if (!getSite(sql, actor, id)) return null
  return storedSnapshot(sql, id) ?? { snapshot: null, synced_at: null }
}

/** The site page's answer: the snapshot with the ignores that apply to the site, so the page can tell the updates to show from the ones set aside. */
export function getSnapshotView(sql: SqlStorage, actor: Actor, id: number): { snapshot: Snapshot | null; synced_at: string | null; ignores: Ignore[] } | null {
  const stored = getSnapshot(sql, actor, id)
  return stored && { ...stored, ignores: ignoresOf(sql, id) }
}

type IgnoreRow = { site_id: number | null; kind: UpdateKind; file: string; version: string }
const asIgnore = (row: IgnoreRow): Ignore => ({ kind: row.kind, file: row.file, version: row.version, scope: row.site_id === null ? 'all' : 'site' })
/** The ignores that apply to a site: its own, and those for every site. */
const ignoresOf = (sql: SqlStorage, siteId: number): Ignore[] =>
  sql.exec<IgnoreRow>('SELECT site_id, kind, file, version FROM sit_ignored WHERE site_id = ? OR site_id IS NULL', siteId).toArray().map(asIgnore)
/** The same for every site at once, read once: what applies to a site, by its id. */
function ignoresOfSites(sql: SqlStorage): (siteId: number) => Ignore[] {
  const rows = sql.exec<IgnoreRow>('SELECT site_id, kind, file, version FROM sit_ignored').toArray()
  return siteId => rows.filter(row => row.site_id === null || row.site_id === siteId).map(asIgnore)
}
/** What is kept beside a snapshot, so lists read two numbers and not the snapshot: how many of its updates are to be shown, and how many are ignored. */
function countUpdates(snapshot: Snapshot, ignores: readonly Ignore[]) {
  const marked = markUpdates(snapshot, ignores)
  const updates = marked.filter(update => !update.ignored).length
  return { updates, ignored: marked.length - updates }
}

/** The site's activity, newest first: the 100 latest entries. */
export function listSiteActivity(sql: SqlStorage, actor: Actor, id: number): ActivityEntry[] | null {
  if (!getSite(sql, actor, id)) return null
  return sql.exec<ActivityEntry>(`SELECT id, at, actor_name, action, target, result, detail FROM sit_activity
    WHERE site_id = ? ORDER BY at DESC, id DESC LIMIT 100`, id).toArray()
}

/**
 * The Aktivitas page (SPEC section 8): every entry, newest first, a page at a time, filtered by site, action, and a
 * time range. Entries of removed sites stay (TC-18). Null for anyone but an admin.
 */
export function listActivity(sql: SqlStorage, actor: Actor, filter: ActivityFilter): ActivityPage | null {
  if (!canManage(actor)) return null
  const where: string[] = []
  const params: unknown[] = []
  const add = (clause: string, value: unknown) => { if (value !== null) { where.push(clause); params.push(value) } }
  add('a.site_id = ?', filter.site)
  add('a.action = ?', filter.action)
  add('a.at >= ?', filter.from)
  add('a.at < ?', filter.to)
  add('a.id < ?', filter.before)
  const rows = sql.exec<Omit<ActivityRecord, 'site_exists'> & { site_exists: number }>(`SELECT a.id, a.at, a.actor_name, a.action, a.target, a.result, a.detail,
      a.site_id, a.site_name, s.id IS NOT NULL AS site_exists
    FROM sit_activity a LEFT JOIN sit_sites s ON s.id = a.site_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY a.id DESC LIMIT ?`, ...params, ACTIVITY_PAGE + 1).toArray()
  const entries = rows.slice(0, ACTIVITY_PAGE).map(row => ({ ...row, site_exists: !!row.site_exists }))
  return { entries, next: rows.length > ACTIVITY_PAGE ? entries[entries.length - 1].id : null }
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
  enqueueJob(sql, storage, { siteId: input.site, kind: 'ping', payload: { log_as: 'Hubungkan', then_sync: true }, runAt: Date.now() + ENROLL_PING_DELAY_MS })
  return { site: findSite(sql, input.site)! }
}

/**
 * Sinkronkan: queues a sync for each site asked (all when `ids` is null) that is enrolled and not paused. A site
 * with a sync already waiting keeps that one. Null for an actor who may not see sites (TC-19).
 */
export function syncSites(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, ids: number[] | null): SyncResult | null {
  if (!canManage(actor)) return null
  const sites = sql.exec<{ id: number; status: SiteStatus; ajax_url: string | null }>('SELECT id, status, ajax_url FROM sit_sites').toArray()
    .filter(site => !ids || ids.includes(site.id))
  const result: SyncResult = { queued: 0, paused: 0, unenrolled: 0 }
  for (const site of sites) {
    if (site.status === 'paused') result.paused++
    else if (!site.ajax_url) result.unenrolled++
    else {
      queueSync(sql, storage, site.id, actor)
      result.queued++
    }
  }
  return result
}

function queueSync(sql: SqlStorage, storage: DurableObjectStorage, id: number, actor: Pick<Actor, 'id' | 'name'> | null) {
  return pendingJob(sql, id, 'sync')
    ?? enqueueJob(sql, storage, { siteId: id, kind: 'sync', payload: actor ? { actor: actor.name } : {}, createdBy: actor?.id ?? null })
}

/**
 * Jeda and Lanjutkan. A paused site gets no jobs: its queued ones end now ("Situs sedang dijeda."). Resuming marks it
 * connected and syncs it at once, which sets `error` if it does not answer.
 */
export function pauseSite(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, id: number, paused: boolean): Site | { error: string } | null {
  const site = getSite(sql, actor, id)
  if (!site) return null
  if (paused === (site.status === 'paused')) return site
  if (paused) {
    if (site.status !== 'connected' && site.status !== 'error') return { error: SITE_MESSAGES.cannotPause }
    sql.exec("UPDATE sit_sites SET status = 'paused' WHERE id = ?", id)
    cancelQueued(sql, id, JOB_MESSAGES.paused)
  } else {
    sql.exec("UPDATE sit_sites SET status = 'connected', error = NULL WHERE id = ?", id)
    queueSync(sql, storage, id, actor)
  }
  logActivity(sql, actor, site, paused ? 'Jeda' : 'Lanjutkan', 'berhasil')
  return findSite(sql, id)
}

/**
 * Notes, tags, and the WP Admin user. Tags no site uses any more are dropped, so the filter lists only tags in use.
 * The login user must be one of the administrators in the last snapshot; the connector checks again at each login.
 */
export function updateSite(sql: SqlStorage, actor: Actor, id: number, input: SiteChanges): Site | { error: string } | null {
  const site = getSite(sql, actor, id)
  if (!site) return null
  if (input.login_user !== undefined) {
    const admins = getSnapshot(sql, actor, id)?.snapshot?.admins ?? []
    if (!admins.includes(input.login_user)) return { error: SITE_MESSAGES.notAdmin }
    if (input.login_user !== site.login_user) {
      sql.exec('UPDATE sit_sites SET login_user = ? WHERE id = ?', input.login_user, id)
      logActivity(sql, actor, site, 'Ubah pengguna login', 'berhasil', input.login_user)
    }
  }
  if (input.notes !== undefined) sql.exec('UPDATE sit_sites SET notes = ? WHERE id = ?', input.notes, id)
  if (input.tags) {
    sql.exec('DELETE FROM sit_site_tags WHERE site_id = ?', id)
    for (const name of input.tags) {
      const tag = sql.exec<{ id: number }>(`INSERT INTO sit_tags (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET name = name RETURNING id`, name).one()
      sql.exec('INSERT OR IGNORE INTO sit_site_tags (site_id, tag_id) VALUES (?, ?)', id, tag.id)
    }
    sql.exec('DELETE FROM sit_tags WHERE id NOT IN (SELECT tag_id FROM sit_site_tags)')
  }
  return findSite(sql, id)
}

export type SiteChanges = { notes?: string; tags?: string[]; login_user?: string }

type KeyRow = { id: number; name: string; url: string | null; ajax_url: string | null; status: SiteStatus; login_user: string | null; public_key: string; private_key_enc: string }

/**
 * A site with its encrypted key, for a `steps` method or a job. Read as the first step under the lock (`ctx.write`):
 * a steps method waits for a running backup before it looks at its arguments, like a `write` method.
 */
function keyRow(sql: SqlStorage, actor: Actor | null, id: number): KeyRow | null {
  if (!canManage(actor)) return null
  return sql.exec<KeyRow>('SELECT id, name, url, ajax_url, status, login_user, public_key, private_key_enc FROM sit_sites WHERE id = ?', id).toArray()[0] ?? null
}

type JobPayload = { log_as?: ActivityAction; actor?: string; then_sync?: boolean }
/** An `update` job's payload: the item as the snapshot showed it when it was chosen. */
type UpdatePayload = Update & { actor?: string }
/**
 * An `update` job's result. `home_before`: the home page was fine before the site's first item of the batch (only on
 * the job that checked). `home`: what broke the home page after this item. `cancelled`: stopped because of it.
 */
type UpdateResult = { version?: string | null; error?: string; home_before?: boolean; home?: string; cancelled?: true; settled?: true }

/**
 * A site's answer to a ping or a sync, kept only if the site still has the key that was used: a reconnection in
 * between wins. An answer makes the site `connected`, a failure `error` (a paused site stays paused); a sync's
 * snapshot replaces the last one, and a failed sync keeps it (TC-11). A connected site that fails raises a "lost"
 * alert. Returns false when the answer was dropped.
 */
function recordAnswer(sql: SqlStorage, id: number, publicKey: string, action: ActivityAction, payload: JobPayload, outcome: { error: string } | { snapshot?: Snapshot }) {
  const error = 'error' in outcome ? outcome.error : null
  const before = sql.exec<{ status: SiteStatus }>('SELECT status FROM sit_sites WHERE id = ? AND public_key = ?', id, publicKey).toArray()[0]?.status
  const synced = 'snapshot' in outcome && outcome.snapshot ? now() : null
  const updated = sql.exec<{ id: number; name: string; url: string | null }>(`UPDATE sit_sites
    SET status = CASE status WHEN 'paused' THEN 'paused' ELSE ? END, error = ?, last_sync_at = coalesce(?, last_sync_at)
    WHERE id = ? AND public_key = ? RETURNING id, name, url`, error ? 'error' : 'connected', error, synced, id, publicKey).toArray()[0]
  if (!updated) return false
  logActivity(sql, payload.actor ? { name: payload.actor } : null, updated, action, error ? 'gagal' : 'berhasil', updated.url ?? '', error ?? '')
  // Connection lost (SPEC section 9): a connected site stops answering. Once, until it answers again.
  if (error && before === 'connected') raiseAlert(sql, { kind: 'lost', site: updated, detail: error })
  if (synced && 'snapshot' in outcome && outcome.snapshot) {
    // The version each component had before it went up is noted against the snapshot this one replaces (TC-27).
    const snapshot = withPrevious(outcome.snapshot, storedSnapshot(sql, id)?.snapshot ?? null)
    const data = JSON.stringify({ ...snapshot, ...countUpdates(snapshot, ignoresOf(sql, id)) })
    sql.exec(`INSERT INTO sit_snapshots (site_id, data, synced_at) VALUES (?, ?, ?)
      ON CONFLICT(site_id) DO UPDATE SET data = excluded.data, synced_at = excluded.synced_at`, id, data, synced)
    settleUnknown(sql, updated, snapshot)
    storeComponents(sql, updated, snapshot)
  }
  return true
}

/**
 * A `ping` job: a signed ping, whose answer alone makes the site `connected`. Logged as the payload's `log_as`, by
 * its `actor` (the system when there is none). A site that answers is synced next after an enrolment, or when it has never been synced.
 */
async function pingJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as JobPayload
  const row = await ctx.write(() => keyRow(ctx.sql, null, job.site_id))
  if (!row?.ajax_url) return { status: 'failed', result: { error: row ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound } }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const result = await callSite(row.ajax_url, job.site_id, key, 'ping', {}, PING_TIMEOUT_MS)
  return ctx.write(() => {
    const kept = recordAnswer(ctx.sql, job.site_id, row.public_key, payload.log_as ?? 'Periksa koneksi', payload, result.ok ? {} : result)
    const synced = ctx.sql.exec('SELECT 1 FROM sit_snapshots WHERE site_id = ?', job.site_id).toArray().length
    if (kept && result.ok && (payload.then_sync || !synced) && row.status !== 'paused') queueSync(ctx.sql, ctx.storage, job.site_id, null)
    return result.ok ? { status: 'done', result: result.body } : { status: 'failed', result: { error: result.error } }
  })
}

/** A `sync` job: the connector's `state`, asking WordPress to look for updates again first. */
async function syncJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as JobPayload
  const row = await ctx.write(() => keyRow(ctx.sql, null, job.site_id))
  if (!row?.ajax_url) return { status: 'failed', result: { error: row ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound } }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const result = await callSite(row.ajax_url, job.site_id, key, 'state', { refresh: true }, SYNC_TIMEOUT_MS)
  const snapshot = result.ok ? parseSnapshot(result.body) : null
  const outcome = !result.ok ? { error: result.error } : snapshot ? { snapshot } : { error: SITE_MESSAGES.badState }
  return ctx.write(() => {
    recordAnswer(ctx.sql, job.site_id, row.public_key, 'Sinkronkan', payload, outcome)
    return 'error' in outcome ? { status: 'failed', result: outcome } : { status: 'done', result: { updates: updatesOf(outcome.snapshot).length } }
  })
}

const UPDATE_TIMEOUT_MS = 120_000
const updateTarget = (update: Update) => update.kind === 'translation' ? update.name : `${update.name} ${update.from} → ${update.to}`

/**
 * Mulai pembaruan (SPEC section 7): one `update` job per item, per site in the order plugins, themes, translations,
 * core, connector. Only items that the site's snapshot still offers, on connected sites, are queued; the rest are counted as
 * skipped. An ignored update is queued like any other: choosing it is the person's own decision. Each site with jobs logs
 * "Mulai pembaruan".
 */
export function startUpdates(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, items: UpdateItem[]): BatchResult | { error: string } | null {
  if (!canManage(actor)) return null
  const batch = crypto.randomUUID()
  const result: BatchResult = { batch, queued: 0, skipped: 0 }
  const running = runningUpdates(sql)
  for (const siteId of [...new Set(items.map(item => item.site))]) {
    const chosen = items.filter(item => item.site === siteId && !running.has(updateKey(item)))
    const site = findSite(sql, siteId)
    const snapshot = site?.status === 'connected' ? getSnapshot(sql, actor, siteId)?.snapshot : null
    const updates = snapshot ? updatesOf(snapshot).filter(update => chosen.some(item => item.kind === update.kind && item.file === update.file)) : []
    result.skipped += items.filter(item => item.site === siteId).length - updates.length
    if (!site || !updates.length) continue
    for (const update of updates) {
      enqueueJob(sql, storage, { siteId, kind: 'update', batchId: batch, createdBy: actor.id, payload: { ...update, actor: actor.name } satisfies UpdatePayload })
    }
    result.queued += updates.length
    logActivity(sql, actor, site, 'Mulai pembaruan', 'berhasil', `${updates.length} item`)
  }
  return result.queued ? result : { error: SITE_MESSAGES.nothingQueued }
}

/** Items a batch has queued or running, by `updateKey`: chosen again, they are skipped. */
function runningUpdates(sql: SqlStorage): Set<string> {
  return new Set(sql.exec<{ site_id: number; kind: UpdateKind; file: string }>(`SELECT site_id, json_extract(payload, '$.kind') AS kind,
      json_extract(payload, '$.file') AS file FROM sit_jobs WHERE kind = 'update' AND status IN ('queued', 'running')`).toArray()
    .map(row => updateKey({ site: row.site_id, kind: row.kind, file: row.file })))
}

/**
 * The Pembaruan page: every update the connected sites' last syncs offer, by site name, then in install order. Ignored
 * ones are in the list, marked: the page hides them unless asked.
 */
export function listUpdates(sql: SqlStorage, actor: Actor): AvailableUpdate[] {
  if (!canManage(actor)) return []
  const running = runningUpdates(sql)
  const ignores = ignoresOfSites(sql)
  return sql.exec<{ id: number; name: string; data: string }>(`SELECT s.id, s.name, sn.data FROM sit_sites s JOIN sit_snapshots sn ON sn.site_id = s.id
    WHERE s.status = 'connected' AND (json_extract(sn.data, '$.updates') > 0 OR json_extract(sn.data, '$.ignored') > 0)
    ORDER BY s.name COLLATE NOCASE, s.id`).toArray()
    .flatMap(row => markUpdates(JSON.parse(row.data) as Snapshot, ignores(row.id))
      .map(update => ({ ...update, site: row.id, site_name: row.name, running: running.has(updateKey({ site: row.id, ...update })) })))
}

/**
 * After ignores were added or removed: the counts kept beside the snapshots they touch, rewritten only when they changed
 * (every snapshot that has updates when `siteIds` is null, as for an ignore that applies to every site).
 */
function recount(sql: SqlStorage, siteIds: number[] | null) {
  const ignores = ignoresOfSites(sql)
  const rows = siteIds === null
    ? sql.exec<{ site_id: number; data: string }>(`SELECT site_id, data FROM sit_snapshots
        WHERE json_extract(data, '$.updates') > 0 OR json_extract(data, '$.ignored') > 0`).toArray()
    : siteIds.flatMap(id => sql.exec<{ site_id: number; data: string }>('SELECT site_id, data FROM sit_snapshots WHERE site_id = ?', id).toArray())
  for (const row of rows) {
    const snapshot = JSON.parse(row.data) as Snapshot & { updates?: number; ignored?: number }
    const counts = countUpdates(snapshot, ignores(row.site_id))
    if (counts.updates !== snapshot.updates || counts.ignored !== snapshot.ignored) {
      sql.exec("UPDATE sit_snapshots SET data = json_set(data, '$.updates', ?, '$.ignored', ?) WHERE site_id = ?", counts.updates, counts.ignored, row.site_id)
    }
  }
}

/**
 * Abaikan pembaruan (SPEC section 10): sets aside the version each item goes to, for its site or (`everywhere`) for every
 * site. An item counts only when the site's last snapshot still offers that version; the rest are skipped. Not a change to
 * a site, so no job, but it is logged like the other things a person does.
 */
export function ignoreUpdates(sql: SqlStorage, actor: Actor, items: IgnoreItem[], everywhere: boolean): IgnoreResult | null {
  if (!canManage(actor)) return null
  const touched = new Set<number>()
  let done = 0
  for (const siteId of new Set(items.map(item => item.site))) {
    const site = findSite(sql, siteId)
    const snapshot = site && storedSnapshot(sql, siteId)?.snapshot
    if (!site || !snapshot) continue
    const offered = updatesOf(snapshot)
    for (const item of items.filter(other => other.site === siteId)) {
      const update = offered.find(other => other.kind === item.kind && other.file === item.file && other.to === item.version)
      if (!update) continue
      sql.exec('INSERT OR IGNORE INTO sit_ignored (site_id, kind, file, version) VALUES (?, ?, ?, ?)', everywhere ? null : siteId, item.kind, item.file, item.version)
      logActivity(sql, actor, site, 'Abaikan pembaruan', 'berhasil', updateTarget(update), everywhere ? 'Berlaku untuk semua situs.' : '')
      touched.add(siteId)
      done++
    }
  }
  if (done) recount(sql, everywhere ? null : [...touched])
  return { done, skipped: items.length - done }
}

/**
 * Batal abaikan: shows the version of each item again. An ignore that was set for every site is removed for every site,
 * so the site's item and the one for every site both end. Items that were not ignored are skipped.
 */
export function unignoreUpdates(sql: SqlStorage, actor: Actor, items: IgnoreItem[]): IgnoreResult | null {
  if (!canManage(actor)) return null
  const touched = new Set<number>()
  let done = 0, everywhere = false
  for (const item of items) {
    const site = findSite(sql, item.site)
    if (!site) continue
    const removed = sql.exec<{ site_id: number | null }>(`DELETE FROM sit_ignored WHERE kind = ? AND file = ? AND version = ?
      AND (site_id = ? OR site_id IS NULL) RETURNING site_id`, item.kind, item.file, item.version, item.site).toArray()
    if (!removed.length) continue
    const everyone = removed.some(row => row.site_id === null)
    const snapshot = storedSnapshot(sql, item.site)?.snapshot
    const update = snapshot && updatesOf(snapshot).find(other => other.kind === item.kind && other.file === item.file && other.to === item.version)
    logActivity(sql, actor, site, 'Batal abaikan pembaruan', 'berhasil', update ? updateTarget(update) : `${item.file} ${item.version}`, everyone ? 'Berlaku untuk semua situs.' : '')
    touched.add(item.site)
    everywhere ||= everyone
    done++
  }
  if (done) recount(sql, everywhere ? null : [...touched])
  return { done, skipped: items.length - done }
}

/** A batch's progress, per site and item (the batch page). Null when it has no jobs, or for anyone but an admin. */
export function getBatch(sql: SqlStorage, actor: Actor, id: string): Batch | null {
  if (!canManage(actor)) return null
  const rows = sql.exec<{ id: number; site_id: number; site_name: string; payload: string; status: BatchItem['status']; result: string | null; created_at: string; busy: number }>(
    `SELECT j.id, j.site_id, s.name AS site_name, j.payload, j.status, j.result, j.created_at,
      EXISTS (SELECT 1 FROM sit_jobs o WHERE o.site_id = j.site_id AND o.status IN ('queued', 'running')) AS busy
    FROM sit_jobs j JOIN sit_sites s ON s.id = j.site_id WHERE j.batch_id = ? AND j.kind = 'update' ORDER BY j.id`, id).toArray()
  if (!rows.length) return null
  const sites = new Map<number, BatchSite>()
  const items = rows.map((row): BatchItem => {
    const { actor: _, ...update } = JSON.parse(row.payload) as UpdatePayload
    const result = JSON.parse(row.result ?? '{}') as UpdateResult
    const site = sites.get(row.site_id) ?? { id: row.site_id, name: row.site_name, home: null, busy: !!row.busy }
    if (result.home_before !== undefined) site.home = result.home_before ? 'ok' : 'broken'
    sites.set(row.site_id, site)
    return { ...update, id: row.id, site: row.site_id, status: result.cancelled ? 'cancelled' : row.status, error: result.error ?? null, note: result.home ?? null }
  })
  return { id, created_at: rows[0].created_at, actor: (JSON.parse(rows[0].payload) as UpdatePayload).actor ?? 'Sistem', sites: [...sites.values()], items }
}

/** The 10 latest batches, newest first. */
export function listBatches(sql: SqlStorage, actor: Actor): BatchSummary[] {
  if (!canManage(actor)) return []
  return sql.exec<BatchSummary>(`SELECT batch_id AS id, min(created_at) AS created_at, coalesce(max(json_extract(payload, '$.actor')), 'Sistem') AS actor,
      count(DISTINCT site_id) AS sites, count(*) AS items, sum(status NOT IN ('queued', 'running')) AS finished, sum(status = 'failed') AS failed
    FROM sit_jobs WHERE batch_id IS NOT NULL AND kind = 'update' GROUP BY batch_id ORDER BY min(id) DESC LIMIT 10`).toArray()
}

/** After a site's last change of a run (an update or a manage action), a sync shows what is installed now (and decides any `unknown`). */
function syncAfterChanges(sql: SqlStorage, storage: DurableObjectStorage, siteId: number, finishing = 0) {
  const more = sql.exec("SELECT 1 FROM sit_jobs WHERE site_id = ? AND kind IN ('update', 'manage') AND id != ? AND status IN ('queued', 'running') LIMIT 1",
    siteId, finishing).toArray().length
  if (!more) queueSync(sql, storage, siteId, null)
}

/**
 * An `update` job: the connector's `update`, never repeated. A known refusal or WordPress's error fails it; a call
 * that may still have reached the site (timeout, server error) leaves it `unknown` for the next sync to decide (TC-10).
 *
 * The home page (SPEC section 7) is opened before the site's first item of the batch and after each item. When it was
 * fine before and is broken after, the site's other queued updates are cancelled (TC-15); a page broken from the start
 * stops nothing (TC-16).
 */
async function updateJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as UpdatePayload
  const { row, before } = await ctx.write(() => ({ row: keyRow(ctx.sql, null, job.site_id), before: homeBefore(ctx.sql, job) }))
  if (!row?.ajax_url || !row.url) return { status: 'failed', result: { error: row ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound } }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const checked = before === null ? await checkHome(row.url) : null
  // The connector gets the version and hash of the zip this dashboard serves now (TC-32), never an address.
  const args = payload.kind === 'connector' ? { kind: payload.kind, ...CONNECTOR } : { kind: payload.kind, file: payload.file }
  const result = await callSite(row.ajax_url, job.site_id, key, 'update', args, UPDATE_TIMEOUT_MS)
  const after = await checkHome(row.url)
  const version = result.ok && typeof result.body.version === 'string' ? result.body.version : null
  const ended: { status: JobOutcome['status']; result: UpdateResult } = !result.ok ? { status: result.uncertain ? 'unknown' : 'failed', result: { error: result.error } }
    : payload.kind !== 'translation' && version === payload.from ? { status: 'failed', result: { error: SITE_MESSAGES.unchanged } }
      : { status: 'done', result: { version } }
  if (checked) ended.result.home_before = checked.ok
  const broke = (before ?? checked?.ok) === true && !after.ok
  if (broke) ended.result.home = `Beranda ${after.problem} sesudahnya.`
  const outcome = ended as JobOutcome
  return ctx.write(() => {
    logUpdate(ctx.sql, row, payload, outcome)
    if (broke) cancelUpdates(ctx.sql, row, job.site_id, homeBrokeAfter(payload.name))
    // The queue marks this job finished after this write, so it still counts as running here.
    syncAfterChanges(ctx.sql, ctx.storage, job.site_id, job.id)
    return outcome
  })
}

/** Whether the home page was fine before the site's first item of this batch; null when no item has checked yet. */
function homeBefore(sql: SqlStorage, job: JobRow): boolean | null {
  if (!job.batch_id) return null
  const row = sql.exec<{ ok: number }>(`SELECT json_extract(result, '$.home_before') AS ok FROM sit_jobs
    WHERE batch_id = ? AND site_id = ? AND kind = 'update' AND id < ? AND json_extract(result, '$.home_before') IS NOT NULL ORDER BY id LIMIT 1`,
  job.batch_id, job.site_id, job.id).toArray()[0]
  return row ? !!row.ok : null
}

/** Ends the site's queued updates, of any batch: its home page broke. Each is logged with the reason. */
function cancelUpdates(sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, siteId: number, error: string) {
  const cancelled = sql.exec<{ payload: string }>(`UPDATE sit_jobs SET status = 'failed', result = ?, finished_at = ?
    WHERE site_id = ? AND kind = 'update' AND status = 'queued' RETURNING payload`,
  JSON.stringify({ error, cancelled: true } satisfies UpdateResult), now(), siteId).toArray()
  for (const job of cancelled) logUpdate(sql, site, JSON.parse(job.payload) as UpdatePayload, { status: 'failed', result: { error } })
}

/** A change job's entry in the activity log: how it ended, with the site's own words or the home page's state after it. */
function logChange(sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, actor: string | undefined, action: ActivityAction, target: string, outcome: JobOutcome) {
  const { error, home } = outcome.result as { error?: string; home?: string }
  const result = outcome.status === 'done' ? 'berhasil' : outcome.status === 'unknown' ? 'tidak diketahui' : 'gagal'
  const detail = [error, outcome.status === 'unknown' && 'Sinkronisasi berikutnya memastikan hasilnya.', home].filter(Boolean).join(' ')
  logActivity(sql, actor ? { name: actor } : null, site, action, result, target, detail)
}

const logUpdate = (sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, payload: UpdatePayload, outcome: JobOutcome) =>
  logChange(sql, site, payload.actor, updateAction(payload.kind), updateTarget(payload), outcome)
const logManage = (sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, payload: ManagePayload, outcome: JobOutcome) =>
  logChange(sql, site, payload.actor, manageAction(payload), payload.name, outcome)

/** What a change that ended `unknown` is settled by: whether the snapshot shows it applied, and how its log entry reads. */
type Settling = { actor?: string; action: ActivityAction; target: string; applied: boolean; unapplied: string }
const settlingUpdate = (payload: UpdatePayload, snapshot: Snapshot): Settling => ({
  actor: payload.actor, action: updateAction(payload.kind), target: updateTarget(payload), applied: updateApplied(snapshot, payload), unapplied: SITE_MESSAGES.unchanged })
const settlingManage = (payload: ManagePayload, snapshot: Snapshot): Settling => ({
  actor: payload.actor, action: manageAction(payload), target: payload.name, applied: manageApplied(snapshot, payload), unapplied: SITE_MESSAGES.manageUnchanged })

/** The site's changes (updates and manage actions) that ended `unknown`, decided by what the snapshot shows (TC-10). */
function settleUnknown(sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, snapshot: Snapshot) {
  const jobs = sql.exec<{ id: number; kind: string; payload: string }>("SELECT id, kind, payload FROM sit_jobs WHERE site_id = ? AND kind IN ('update', 'manage') AND status = 'unknown'", site.id).toArray()
  for (const job of jobs) {
    const settling = job.kind === 'update' ? settlingUpdate(JSON.parse(job.payload) as UpdatePayload, snapshot) : settlingManage(JSON.parse(job.payload) as ManagePayload, snapshot)
    const outcome: JobOutcome = settling.applied ? { status: 'done', result: { settled: true } } : { status: 'failed', result: { error: settling.unapplied, settled: true } }
    sql.exec('UPDATE sit_jobs SET status = ?, result = ? WHERE id = ?', outcome.status, JSON.stringify(outcome.result), job.id)
    logActivity(sql, settling.actor ? { name: settling.actor } : null, site, settling.action, settling.applied ? 'berhasil' : 'gagal', settling.target,
      settling.applied ? 'Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.' : `${settling.unapplied} Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.`)
  }
}

/** A `manage` job's payload: the action as it was chosen, and the component's name for the log. */
type ManagePayload = ManageItem & { name: string; actor?: string }
/** A `manage` job's result. `home`: what was wrong with the home page after the action, when it was fine before. */
type ManageResult = { error?: string; home?: string; settled?: true }
const MANAGE_TIMEOUT_MS = 120_000
/** The actions after which the home page is checked: they change what runs on the site (an install only when it activates). */
const watched = (item: ManageItem) => item.op === 'install' ? item.activate : item.op !== 'delete'
/** What the command carries: the component (and the version to put back), or the slug to install. Never the label, never an address. */
const manageArgs = (item: ManageItem) => item.op === 'install' ? { op: item.op, kind: item.kind, slug: item.slug, activate: item.activate }
  : item.op === 'rollback' ? { op: item.op, kind: item.kind, file: item.file, version: item.version }
    : { op: item.op, kind: item.kind, file: item.file }

/**
 * Plugin & tema (SPEC section 10): queues one `manage` job for an action on a component the site's last snapshot shows,
 * or for installing one from wordpress.org. What the snapshot says cannot be done is refused here, before any job (the
 * connector refuses it again). A component (an install: a slug) with an action already waiting gets no second one.
 * Returns the site, busy now.
 */
export function startManage(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, id: number, item: ManageItem): Site | { error: string } | null {
  const site = getSite(sql, actor, id)
  if (!site) return null
  if (site.status === 'paused') return { error: SITE_MESSAGES.paused }
  if (site.status !== 'connected') return { error: SITE_MESSAGES.notConnected }
  const snapshot = getSnapshot(sql, actor, id)?.snapshot
  if (!snapshot) return { error: SITE_MESSAGES.notSynced }
  const refusal = manageRefusal(snapshot, item)
  if (refusal) return { error: refusal }
  const waiting = (item.op === 'install'
    ? sql.exec(`SELECT 1 FROM sit_jobs WHERE site_id = ? AND kind = 'manage' AND status IN ('queued', 'running')
        AND json_extract(payload, '$.op') = 'install' AND json_extract(payload, '$.kind') = ? AND json_extract(payload, '$.slug') = ?`, id, item.kind, item.slug)
    : sql.exec(`SELECT 1 FROM sit_jobs WHERE site_id = ? AND kind = 'manage' AND status IN ('queued', 'running')
        AND json_extract(payload, '$.kind') = ? AND json_extract(payload, '$.file') = ?`, id, item.kind, item.file)).toArray().length
  if (waiting) return { error: SITE_MESSAGES.manageRunning }
  // The refusal above found the component, but an install has none yet.
  const component = item.op === 'install' ? null : (item.kind === 'plugin' ? snapshot.plugins : snapshot.themes).find(c => c.file === item.file)!
  const name = item.op === 'install' ? item.name : component!.name
  // A version put back is told afterwards by the installed version moving from this one.
  const queued: ManageItem = item.op === 'rollback' ? { ...item, from: component!.version } : item
  enqueueJob(sql, storage, { siteId: id, kind: 'manage', createdBy: actor.id, payload: { ...queued, name, actor: actor.name } satisfies ManagePayload })
  return findSite(sql, id)
}

/**
 * A `manage` job: the connector's `manage`, never repeated. A known refusal or WordPress's error fails it; a call that
 * may still have reached the site leaves it `unknown` for the next sync to decide. Around an activation, a deactivation,
 * or an install that activates, the home page is opened; broken after, when it was fine before, is reported with no
 * automatic undo.
 */
async function manageJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as ManagePayload
  const row = await ctx.write(() => keyRow(ctx.sql, null, job.site_id))
  if (!row?.ajax_url || !row.url) return { status: 'failed', result: { error: row ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound } }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const around = watched(payload)
  const before = around ? await checkHome(row.url) : null
  const result = await callSite(row.ajax_url, job.site_id, key, 'manage', manageArgs(payload), MANAGE_TIMEOUT_MS)
  const after = around ? await checkHome(row.url) : null
  const ended: { status: JobOutcome['status']; result: ManageResult } = result.ok ? { status: 'done', result: {} }
    : { status: result.uncertain ? 'unknown' : 'failed', result: { error: result.error } }
  if (before?.ok && after && !after.ok) ended.result.home = `Beranda ${after.problem} sesudahnya.`
  const outcome = ended as JobOutcome
  return ctx.write(() => {
    logManage(ctx.sql, row, payload, outcome)
    syncAfterChanges(ctx.sql, ctx.storage, job.site_id, job.id)
    return outcome
  })
}

/** A ping or sync whose claim went stale: what its own timeout would have done. */
const staleAnswer = (action: (payload: JobPayload) => ActivityAction) => (sql: SqlStorage, _storage: DurableObjectStorage, job: JobRow) => {
  const site = sql.exec<{ public_key: string }>('SELECT public_key FROM sit_sites WHERE id = ?', job.site_id).toArray()[0]
  const payload = JSON.parse(job.payload) as JobPayload
  if (site) recordAnswer(sql, job.site_id, site.public_key, action(payload), payload, { error: JOB_MESSAGES.stale })
}

/** A change job whose claim went stale: logged as `unknown`, and a sync decides it. */
const staleChange = <Payload>(log: (sql: SqlStorage, site: Pick<Site, 'id' | 'name'>, payload: Payload, outcome: JobOutcome) => void) =>
  (sql: SqlStorage, storage: DurableObjectStorage, job: JobRow) => {
    const site = sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', job.site_id).toArray()[0]
    if (!site) return
    log(sql, site, JSON.parse(job.payload) as Payload, { status: 'unknown', result: { error: JOB_MESSAGES.stale } })
    syncAfterChanges(sql, storage, job.site_id)
  }

/** What the queue runs (jobs.ts). */
const KINDS: Record<string, JobKind> = {
  ping: { requests: 1, changes: false, run: pingJob, timedOut: staleAnswer(payload => payload.log_as ?? 'Periksa koneksi') },
  sync: { requests: 1, changes: false, run: syncJob, timedOut: staleAnswer(() => 'Sinkronkan') },
  // The home page before (first item only), the update, the home page after.
  update: { requests: 3, changes: true, run: updateJob, timedOut: staleChange(logUpdate) },
  // The home page before and after (activate and deactivate only), the action.
  manage: { requests: 3, changes: true, run: manageJob, timedOut: staleChange(logManage) },
}

/** Deletes finished jobs and activity entries past their retention (SPEC section 3). Both deletes use an index. */
export function pruneOld(sql: SqlStorage, now = Date.now()) {
  const before = (days: number) => new Date(now - days * 86_400_000).toISOString()
  sql.exec("DELETE FROM sit_jobs WHERE finished_at < ? AND status NOT IN ('queued', 'running')", before(RETENTION_DAYS.jobs))
  sql.exec('DELETE FROM sit_activity WHERE at < ?', before(RETENTION_DAYS.activity))
}

/**
 * The Db alarm: old data goes first, then monitoring (uptime checks and daily syncs, src/features/monitor), then alerts
 * (src/features/alerts), then the queue with what is left of the alarm's requests. A monitoring failure is logged and does not stop the queue.
 */
export async function runAlarm(ctx: RpcContext) {
  await ctx.write(() => pruneOld(ctx.sql))
  let used = 0
  try {
    used = await runMonitor(ctx)
  } catch (error) {
    console.error('monitor: the alarm\'s checks failed', error)
  }
  // Alerts the checks just raised go out in the same alarm; delivery never throws (TC-25).
  used += await deliverAlerts(ctx)
  await runQueue(ctx, KINDS, used)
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
    const removed = ctx.sql.exec<{ id: number; name: string }>('DELETE FROM sit_sites WHERE id = ? RETURNING id, name', id).toArray()[0]
    if (!removed) return null
    logActivity(ctx.sql, actor, removed, 'Hapus situs', 'berhasil', row.url ?? '',
      forgotten ? 'Connector menghapus kuncinya.' : row.ajax_url ? 'Connector tidak bisa dihubungi; kuncinya tetap ada di situs.' : '')
    return { removed: true, forgotten }
  })
}

/**
 * WP Admin (SPEC section 6): asks the connector for a one-time token for the site's login user and returns the link
 * that uses it. Not a job: the person waits for the link, as for a removal. The link is returned once and never stored;
 * the activity log gets the user only (TC-04).
 */
export async function loginSite(ctx: RpcContext, actor: Actor, id: number): Promise<LoginResult | { error: string } | null> {
  const row = await ctx.write(() => keyRow(ctx.sql, actor, id))
  if (!row) return null
  if (row.status === 'paused') return { error: SITE_MESSAGES.paused }
  const { ajax_url: ajaxUrl, login_user: user } = row
  if (row.status !== 'connected' || !ajaxUrl) return { error: SITE_MESSAGES.notConnected }
  if (!user) return { error: SITE_MESSAGES.noLoginUser }
  const key = await signingKey(ctx.env.SETTINGS_KEY, row.public_key, row.private_key_enc)
  const result = await callSite(ajaxUrl, id, key, 'login', { user }, LOGIN_TIMEOUT_MS)
  const token = result.ok && typeof result.body.token === 'string' && /^[a-f0-9]{64}$/.test(result.body.token) ? result.body.token : null
  const error = !result.ok ? result.error : token ? null : SITE_MESSAGES.badState
  return ctx.write(() => {
    const site = ctx.sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', id).toArray()[0]
    if (!site) return null
    logActivity(ctx.sql, actor, site, 'Login WP Admin', token ? 'berhasil' : 'gagal', user, error ?? '')
    if (!token) return { error: error ?? SITE_MESSAGES.badState }
    const url = new URL(ajaxUrl)
    url.searchParams.set('action', 'jagawp_login')
    url.searchParams.set('token', token)
    return { url: url.toString() }
  })
}
