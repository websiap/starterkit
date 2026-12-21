// Retention (SPEC section 12, TC-38): keeps each site's last N finished backups and deletes from the bucket everything
// none of them needs: the folders of other backups (older, failed, deleted) and the contents (blobs, packs) no kept
// manifest uses, then writes the latest index without them. Runs as jobs of kind `backup_prune` on the sites plugin's
// queue, never while a backup of the same site runs (startBackup and deleteBackup check), so no running backup can
// count on content being deleted.
import type { RpcContext } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import { enqueueJob, pendingJob, type JobKind, type JobOutcome, type JobRow } from '@/features/sites/jobs'
import { canManage, logActivity } from '@/features/sites/store'
import { getSetting } from '@/features/settings/server'
import { BACKUP_MESSAGES } from './contract'
import { backupFolder, BadAnswer, deleteObjects, gunzipBytes, LIST_PAGES, listPage, parseIndex, parseManifest, readGzip, readObject, S3Error, siteFolder, writeIndex } from './run'
import { s3Config } from './server'
import { restoreSources } from './restore'

/** Manifests read per job, besides the index. */
const MANIFESTS_PER_JOB = 8
/** DeleteObjects requests per job (1,000 keys each). */
const DELETES_PER_JOB = 8

type Payload =
  | { stage: 'read'; kept: string[] | null; read: number; live: string[] }
  | { stage: 'list'; kept: string[]; live: string[]; token: string | null; dead: string[]; used: number }
  | { stage: 'delete'; kept: string[]; live: string[]; dead: string[]; used: number }

/** Queues a retention run for a site unless one is waiting already. Runs inside a write. */
export function queuePrune(sql: SqlStorage, storage: DurableObjectStorage, siteId: number) {
  if (pendingJob(sql, siteId, 'backup_prune')) return
  const payload: Payload = { stage: 'read', kept: null, read: 0, live: [] }
  enqueueJob(sql, storage, { siteId, kind: 'backup_prune', payload })
}

export const pruneWaiting = (sql: SqlStorage, siteId: number) => pendingJob(sql, siteId, 'backup_prune') !== null

/** Hapus backup: the row goes now, its files at the retention run queued here. Null for one the actor may not see. */
export function deleteBackup(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor | null, id: string): { ok: true } | { error: string } | null {
  if (!canManage(actor)) return null
  const row = sql.exec<{ site_id: number; status: string; started_at: string; name: string }>(`SELECT b.site_id, b.status, b.started_at, s.name
    FROM bak_backups b JOIN sit_sites s ON s.id = b.site_id WHERE b.id = ?`, id).toArray()[0]
  if (!row) return null
  if (restoreSources(sql, row.site_id).includes(id)) return { error: BACKUP_MESSAGES.inUse }
  if (sql.exec("SELECT 1 FROM bak_backups WHERE site_id = ? AND status = 'running'", row.site_id).toArray().length) return { error: BACKUP_MESSAGES.running }
  sql.exec('DELETE FROM bak_backups WHERE id = ?', id)
  logActivity(sql, actor, { id: row.site_id, name: row.name }, 'Hapus backup', 'berhasil', row.started_at)
  queuePrune(sql, storage, row.site_id)
  return { ok: true }
}

const failed = (error: string): JobOutcome => ({ status: 'failed', result: { error } })

async function pruneJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as Payload
  const config = await s3Config(ctx)
  if ('error' in config) return failed(config.error)
  const site = job.site_id
  const next = (state: Payload) => ctx.write(() => {
    enqueueJob(ctx.sql, ctx.storage, { siteId: site, kind: 'backup_prune', payload: state })
    return { status: 'done', result: { stage: state.stage } } as JobOutcome
  })
  try {
    if (payload.stage === 'read') {
      // The newest N, and any older one a restore is reading.
      const kept = payload.kept ?? await ctx.write(() => {
        const newest = ctx.sql.exec<{ id: string }>(`SELECT id FROM bak_backups WHERE site_id = ? AND status = 'done'
          ORDER BY finished_at DESC LIMIT ?`, site, getSetting(ctx.sql, 'sitebackup.keep')).toArray().map(row => row.id)
        return [...new Set([...newest, ...restoreSources(ctx.sql, site)])]
      })
      const live = new Set(payload.live)
      const batch = kept.slice(payload.read, payload.read + MANIFESTS_PER_JOB)
      if (batch.length) {
        // The newest kept backup's index knows where every kept content lives: indexes only ever grow, except here.
        const indexText = await readGzip(config, `${backupFolder(site, kept[0]!)}index.json.gz`)
        const index = indexText === null ? null : parseIndex(indexText)
        if (!index) return failed('Indeks backup terbaru tidak terbaca; backup lama tidak dihapus.')
        for (const id of batch) {
          const text = await readGzip(config, `${backupFolder(site, id)}manifest.json.gz`)
          const manifest = text === null ? null : parseManifest(text)
          // Without a kept backup's list, nothing can be called unused: stop, delete nothing.
          if (!manifest) return failed(`Daftar file backup ${id} tidak terbaca; backup lama tidak dihapus.`)
          for (const [, , , sha] of manifest.files) {
            const entry = index[sha]
            if (!entry) return failed(`Indeks backup tidak memuat isi backup ${id}; backup lama tidak dihapus.`)
            live.add(entry[0])
          }
        }
      }
      const read = payload.read + batch.length
      if (read < kept.length) return next({ stage: 'read', kept, read, live: [...live] })
      return next({ stage: 'list', kept, live: [...live], token: null, dead: [], used: 0 })
    }

    if (payload.stage === 'list') {
      const live = new Set(payload.live)
      const kept = new Set(payload.kept)
      const dead = [...payload.dead]
      let used = payload.used
      let token = payload.token
      const prefix = siteFolder(site)
      for (let page = 0; page < LIST_PAGES; page++) {
        const { objects, next: after } = await listPage(config, prefix, token)
        for (const { key, size } of objects) {
          const rest = key.slice(prefix.length)
          const backup = /^backups\/([^/]+)\//.exec(rest)?.[1]
          const unused = backup ? !kept.has(backup) : /^(blobs|packs)\//.test(rest) && !live.has(rest)
          if (unused) dead.push(key)
          else used += size
        }
        token = after
        if (!token) break
      }
      if (token) return next({ stage: 'list', kept: payload.kept, live: payload.live, token, dead, used })
      return next({ stage: 'delete', kept: payload.kept, live: payload.live, dead, used })
    }

    const dead = [...payload.dead]
    for (let i = 0; i < DELETES_PER_JOB && dead.length; i++) await deleteObjects(config, dead.splice(0, 1000))
    if (dead.length) return next({ ...payload, dead })
    let used = payload.used
    if (payload.kept.length) {
      const key = `${backupFolder(site, payload.kept[0]!)}index.json.gz`
      const bytes = await readObject(config, key)
      const index = bytes ? parseIndex(await gunzipBytes(bytes).catch(() => '')) : null
      if (bytes && index) {
        const live = new Set(payload.live)
        const kept = Object.fromEntries(Object.entries(index).filter(([, [location]]) => live.has(location)))
        // The listing counted the index as it was.
        if (Object.keys(kept).length !== Object.keys(index).length) used += await writeIndex(config, key, kept) - bytes.byteLength
      }
    }
    return ctx.write(() => {
      const keptIds = payload.kept
      // Rows of finished backups that are no longer kept go with their files; failed ones stay listed, with nothing left to restore.
      ctx.sql.exec(`DELETE FROM bak_backups WHERE site_id = ? AND status = 'done' AND id NOT IN (SELECT value FROM json_each(?))`, site, JSON.stringify(keptIds))
      ctx.sql.exec('UPDATE bak_sites SET used_bytes = ? WHERE site_id = ?', used, site)
      return { status: 'done', result: { deleted: payload.dead.length } } as JobOutcome
    })
  } catch (error) {
    if (error instanceof S3Error || error instanceof BadAnswer) return failed(error.message)
    console.error(`sitebackup: retention job ${job.id} failed`, error)
    return failed(error instanceof TypeError ? BACKUP_MESSAGES.unreachable : 'Penghapusan backup lama gagal.')
  }
}

/** Up to 8 manifests and the index; or 10 list pages; or 8 deletes, then the index read and written. */
export const PRUNE_KIND: JobKind = { requests: 12, changes: false, run: pruneJob }
