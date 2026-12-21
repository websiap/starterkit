// "Backup dulu" (SPEC section 12): the updates of a site run only after its backup is `done`. The update jobs are queued
// at once but held (`sit_jobs.hold`, jobs.ts) under the backup's id; `backupEnded` (restore.ts) releases them when the
// backup is done, or ends them when it failed.
import { SITE_MESSAGES, type Actor, type BatchResult, type UpdateItem } from '@/features/sites/contract'
import { queueUpdates, canManage } from '@/features/sites/store'
import { startBackup } from './jobs'
import { restoreActive, updatesHold } from './restore'

export type RefusedSite = { site: number; name: string; error: string }
export type BackupBatchResult = BatchResult & { refused: RefusedSite[] }

/**
 * Mulai pembaruan with "Backup dulu": per site, the backup already running is waited for (it started before any of these
 * updates, so it holds the state they would change), otherwise a new one starts. A site whose backup cannot start gets
 * no updates and is listed in `refused` with the reason. `{ error }` when nothing was queued. Runs inside a write.
 */
export function startUpdatesWithBackup(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, items: UpdateItem[]): BackupBatchResult | { error: string } | null {
  if (!canManage(actor)) return null
  const holds = new Map<number, string>()
  const refused: RefusedSite[] = []
  for (const site of new Set(items.map(item => item.site))) {
    const row = sql.exec<{ name: string }>('SELECT name FROM sit_sites WHERE id = ?', site).toArray()[0]
    if (!row) continue
    const running = sql.exec<{ id: string }>("SELECT id FROM bak_backups WHERE site_id = ? AND status = 'running'", site).toArray()[0]
    if (running && !restoreActive(sql, site)) {
      holds.set(site, updatesHold(running.id))
      continue
    }
    const backup = startBackup(sql, storage, actor, site, 'update')
    if (backup && 'id' in backup) holds.set(site, updatesHold(backup.id))
    else if (backup) refused.push({ site, name: row.name, error: backup.error })
  }
  const batch = crypto.randomUUID()
  const { queued, skipped } = queueUpdates(sql, storage, actor, batch, items.filter(item => holds.has(item.site)), holds)
  if (!queued) return { error: refused[0]?.error ?? SITE_MESSAGES.nothingQueued }
  return { batch, queued, skipped: skipped + items.filter(item => !holds.has(item.site)).length, refused }
}
