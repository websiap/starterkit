// What server.ts, schedules.ts, and the live calls (live.ts) all read and write: a site with its key, the activity log, a site's
// stored snapshot and the ignores that apply to it, and the queue of updates. Runs inside the Db Durable Object.
import {
  readMaintenance, updateKey, updatesOf,
  type ActivityAction, type Actor, type Ignore, type Site, type SiteStatus, type Snapshot, type Update, type UpdateItem, type UpdateKind,
} from './contract'
import { enqueueJob } from './jobs'

/** Only an admin changes sites; `null` is the system itself (the jobs that follow an enrolment, a schedule's run). */
export const canManage = (actor: Actor | null) => actor === null || actor?.role === 'admin'

export type KeyRow = { id: number; name: string; url: string | null; ajax_url: string | null; status: SiteStatus; login_user: string | null; public_key: string; private_key_enc: string }

/**
 * A site with its encrypted key, for a `steps` method or a job. Read as the first step under the lock (`ctx.write`):
 * a steps method waits for a running backup before it looks at its arguments, like a `write` method.
 */
export function keyRow(sql: SqlStorage, actor: Actor | null, id: number): KeyRow | null {
  if (!canManage(actor)) return null
  return sql.exec<KeyRow>('SELECT id, name, url, ajax_url, status, login_user, public_key, private_key_enc FROM sit_sites WHERE id = ?', id).toArray()[0] ?? null
}

/** Appends to the activity log. Keys, tokens, and login links never go in it (TC-04). */
export function logActivity(sql: SqlStorage, actor: Pick<Actor, 'name'> | null, site: Pick<Site, 'id' | 'name'> | null, action: ActivityAction, result: string, target = '', detail = '') {
  sql.exec('INSERT INTO sit_activity (actor_name, site_id, site_name, action, target, result, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.name ?? 'Sistem', site?.id ?? null, site?.name ?? '', action, target, result, detail)
}

/** A site's stored snapshot and when it was made, without the counts kept beside it. Null before the first sync. */
export function storedSnapshot(sql: SqlStorage, id: number): { snapshot: Snapshot; synced_at: string } | null {
  const row = sql.exec<{ data: string; synced_at: string }>('SELECT data, synced_at FROM sit_snapshots WHERE site_id = ?', id).toArray()[0]
  if (!row) return null
  const { updates: _updates, ignored: _ignored, ...snapshot } = JSON.parse(row.data) as Snapshot & { updates: number; ignored: number }
  // What a sync added after this row was written is not in it: the page reads `maintenance` without a check.
  return { snapshot: { ...snapshot, maintenance: readMaintenance(snapshot.maintenance) }, synced_at: row.synced_at }
}

type IgnoreRow = { site_id: number | null; kind: UpdateKind; file: string; version: string }
const asIgnore = (row: IgnoreRow): Ignore => ({ kind: row.kind, file: row.file, version: row.version, scope: row.site_id === null ? 'all' : 'site' })
/** The ignores that apply to a site: its own, and those for every site. */
export const ignoresOf = (sql: SqlStorage, siteId: number): Ignore[] =>
  sql.exec<IgnoreRow>('SELECT site_id, kind, file, version FROM sit_ignored WHERE site_id = ? OR site_id IS NULL', siteId).toArray().map(asIgnore)
/** The same for every site at once, read once: what applies to a site, by its id. */
export function ignoresOfSites(sql: SqlStorage): (siteId: number) => Ignore[] {
  const rows = sql.exec<IgnoreRow>('SELECT site_id, kind, file, version FROM sit_ignored').toArray()
  return siteId => rows.filter(row => row.site_id === null || row.site_id === siteId).map(asIgnore)
}

/** What an `update` job carries: the update from the snapshot, and who asked for it. */
export type UpdatePayload = Update & { actor?: string }

/** Items a batch has queued or running, by `updateKey`: chosen again, they are skipped. */
export function runningUpdates(sql: SqlStorage): Set<string> {
  return new Set(sql.exec<{ site_id: number; kind: UpdateKind; file: string }>(`SELECT site_id, json_extract(payload, '$.kind') AS kind,
      json_extract(payload, '$.file') AS file FROM sit_jobs WHERE kind = 'update' AND status IN ('queued', 'running')`).toArray()
    .map(row => updateKey({ site: row.site_id, kind: row.kind, file: row.file })))
}

/**
 * Queues one `update` job per item for `batch`, per site in the order plugins, themes, translations, core, connector.
 * Only items that the site's snapshot still offers, on connected sites, and that no batch already has queued or running,
 * are queued; the rest are counted as skipped. Each site with jobs logs "Mulai pembaruan". `by` is a person, or a schedule
 * (no id). A site in `holds` has its jobs held (see `enqueueJob`). Runs inside a write.
 */
export function queueUpdates(sql: SqlStorage, storage: DurableObjectStorage, by: { id: number | null; name: string }, batch: string, items: UpdateItem[], holds?: Map<number, string>) {
  const result = { queued: 0, skipped: 0, sites: 0 }
  const running = runningUpdates(sql)
  for (const siteId of [...new Set(items.map(item => item.site))]) {
    const chosen = items.filter(item => item.site === siteId && !running.has(updateKey(item)))
    const site = sql.exec<{ id: number; name: string; status: SiteStatus }>('SELECT id, name, status FROM sit_sites WHERE id = ?', siteId).toArray()[0]
    const snapshot = site?.status === 'connected' ? storedSnapshot(sql, siteId)?.snapshot : null
    const updates = snapshot ? updatesOf(snapshot).filter(update => chosen.some(item => item.kind === update.kind && item.file === update.file)) : []
    result.skipped += items.filter(item => item.site === siteId).length - updates.length
    if (!site || !updates.length) continue
    for (const update of updates) {
      enqueueJob(sql, storage, { siteId, kind: 'update', batchId: batch, createdBy: by.id, payload: { ...update, actor: by.name } satisfies UpdatePayload, hold: holds?.get(siteId) })
    }
    result.queued += updates.length
    result.sites++
    logActivity(sql, by, site, 'Mulai pembaruan', 'berhasil', `${updates.length} item`)
  }
  return result
}
