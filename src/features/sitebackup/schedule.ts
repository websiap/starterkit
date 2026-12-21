// Scheduled backups (SPEC section 12): daily or weekly per site, at an hour on a time zone's clock. The sites plugin's
// alarm runs `runBackupSchedules` before its queue; a due site gets a backup like Backup sekarang, by the system.
import type { RpcContext } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import { scheduleAlarm } from '@/features/sites/jobs'
import { canManage, logActivity } from '@/features/sites/store'
import { nextBackupRun, parseScheduleInput, BACKUP_MESSAGES, type BackupSchedule } from './contract'
import { startBackup } from './jobs'

const iso = (ms: number) => new Date(ms).toISOString()

export function readSchedule(sql: SqlStorage, siteId: number): BackupSchedule {
  return sql.exec<BackupSchedule>('SELECT schedule, weekday, hour, time_zone, next_at FROM bak_sites WHERE site_id = ?', siteId).toArray()[0]
    ?? { schedule: 'off', weekday: null, hour: null, time_zone: null, next_at: null }
}

/** Sets a site's schedule. Null for a site the actor may not see; `{ error }` for a bad one. Runs inside a write. */
export function setSchedule(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor | null, siteId: number, body: unknown, now = Date.now()): BackupSchedule | { error: string } | null {
  if (!canManage(actor)) return null
  const site = sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (!site) return null
  const input = parseScheduleInput(body)
  if (!input) return { error: BACKUP_MESSAGES.badSchedule }
  const next = nextBackupRun(now, input)
  sql.exec('INSERT OR IGNORE INTO bak_sites (site_id) VALUES (?)', siteId)
  sql.exec('UPDATE bak_sites SET schedule = ?, weekday = ?, hour = ?, time_zone = ?, next_at = ? WHERE site_id = ?',
    input.schedule, input.weekday, input.hour, input.time_zone, next === null ? null : iso(next), siteId)
  const words = input.schedule === 'off' ? 'mati' : input.schedule === 'daily' ? `harian ${String(input.hour).padStart(2, '0')}:00 (${input.time_zone})`
    : `mingguan, hari ${input.weekday}, ${String(input.hour).padStart(2, '0')}:00 (${input.time_zone})`
  logActivity(sql, actor, site, 'Ubah jadwal backup', 'berhasil', '', words)
  scheduleAlarm(sql, storage)
  return readSchedule(sql, siteId)
}

/**
 * The alarm's part: a backup for each site whose time came, then its next time. One that cannot start (not connected,
 * an old connector, storage full, one still running) is logged and waits for its next time. Returns how many started.
 */
export async function runBackupSchedules(ctx: RpcContext, now = Date.now()): Promise<number> {
  return ctx.write(() => {
    const due = ctx.sql.exec<{ site_id: number; schedule: 'daily' | 'weekly'; weekday: number | null; hour: number; time_zone: string; name: string }>(`SELECT b.site_id, b.schedule,
      b.weekday, b.hour, b.time_zone, s.name FROM bak_sites b JOIN sit_sites s ON s.id = b.site_id WHERE b.next_at IS NOT NULL AND b.next_at <= ?`, iso(now)).toArray()
    let started = 0
    for (const row of due) {
      const next = nextBackupRun(now, row)
      ctx.sql.exec('UPDATE bak_sites SET next_at = ? WHERE site_id = ?', next === null ? null : iso(next), row.site_id)
      if (ctx.sql.exec("SELECT 1 FROM sit_sites WHERE id = ? AND status = 'paused'", row.site_id).toArray().length) continue
      // Its next time is set already: a failure here cannot bring the alarm back for it every minute.
      try {
        const result = startBackup(ctx.sql, ctx.storage, null, row.site_id, 'scheduled')
        if (result && 'id' in result) started++
        else if (result) logActivity(ctx.sql, null, { id: row.site_id, name: row.name }, 'Backup situs', 'gagal', '', `Backup terjadwal tidak dimulai: ${result.error}`)
      } catch (error) {
        console.error(`sitebackup: the scheduled backup of site ${row.site_id} failed to start`, error)
      }
    }
    if (due.length) scheduleAlarm(ctx.sql, ctx.storage)
    return started
  })
}
