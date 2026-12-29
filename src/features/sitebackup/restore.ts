// Restore (SPEC section 12, TC-37, TC-39; design in docs/jagawp/phases/F5-backup.md, "Restore"). The admin types the
// site's address; a fresh backup runs first and the restore starts only when it is done. Then jobs of kind `restore`
// call the connector's `restore_step` until it is done, with presigned GETs for what it asks for. The connector checks
// the backup's HMAC (or its "Izinkan pemulihan" switch) and every SHA-256 itself: the dashboard is not trusted with that.
import type { RpcContext } from '@/server/plugin'
import { SITE_MESSAGES, type Actor } from '@/features/sites/contract'
import { enqueueJob, failHeld, JOB_MESSAGES, pendingJob, releaseHeld, type JobKind, type JobOutcome, type JobRow } from '@/features/sites/jobs'
import { signingKey } from '@/features/sites/keys'
import { callSite } from '@/features/sites/remote'
import { canManage, keyRow, logActivity } from '@/features/sites/store'
import { BACKUP_MESSAGES, parseRestoreAnswer, parseRestoreInput, sameAddress, SCOPE_LABELS, type Restore, type RestoreScope } from './contract'
import { startBackup } from './jobs'
import { backupFolder, bucketKey, URL_SECONDS } from './run'
import { presign } from './s3'
import { s3Config } from './server'

/** The connector works 20 s a step, plus its downloads in flight. */
const STEP_TIMEOUT_MS = 120_000
/**
 * When a step with no answer, or one with HTTP 5xx, is sent again. Together longer than the 10 minutes WordPress shows its
 * maintenance page after the last step that ran: connectors before 0.6.1 answer 503 to their own next step until then.
 */
export const RESTORE_RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 240_000, 240_000]

type Payload = { restore: string; backup: string; scope: RestoreScope; needs: string[]; attempt: number; actor: string }

const iso = () => new Date().toISOString()

export function getRestore(sql: SqlStorage, id: string): Restore | null {
  return sql.exec<Restore>('SELECT id, site_id, backup_id, backup_at, before_id, scope, status, step, started_at, finished_at, error FROM bak_restores WHERE id = ?', id).toArray()[0] ?? null
}

export const siteRestores = (sql: SqlStorage, siteId: number): Restore[] =>
  sql.exec<Restore>(`SELECT id, site_id, backup_id, backup_at, before_id, scope, status, step, started_at, finished_at, error FROM bak_restores
    WHERE site_id = ? ORDER BY started_at DESC LIMIT 10`, siteId).toArray()

/** A restore of the site is waiting or running. */
export const restoreActive = (sql: SqlStorage, siteId: number) =>
  sql.exec("SELECT 1 FROM bak_restores WHERE site_id = ? AND status IN ('waiting', 'running')", siteId).toArray().length > 0

/** Backups an active restore reads: retention keeps them, and they cannot be deleted. */
export const restoreSources = (sql: SqlStorage, siteId: number): string[] =>
  sql.exec<{ backup_id: string }>("SELECT backup_id FROM bak_restores WHERE site_id = ? AND status IN ('waiting', 'running')", siteId).toArray().map(row => row.backup_id)

/**
 * Pulihkan: checks the typed address and the backup, then starts the backup made first (TC-39). Null for a site or
 * backup the actor may not see. Runs inside a write.
 */
export function startRestore(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor | null, siteId: number, body: unknown): Restore | { error: string } | null {
  if (!canManage(actor)) return null
  const site = sql.exec<{ url: string | null }>('SELECT url FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (!site) return null
  const input = parseRestoreInput(body)
  if (!input) return { error: BACKUP_MESSAGES.badRestore }
  const backup = sql.exec<{ finished_at: string }>("SELECT finished_at FROM bak_backups WHERE id = ? AND site_id = ? AND status = 'done'", input.backup, siteId).toArray()[0]
  if (!backup) return { error: BACKUP_MESSAGES.badRestore }
  if (!site.url || !sameAddress(input.confirm, site.url)) return { error: BACKUP_MESSAGES.badConfirm }
  if (restoreActive(sql, siteId)) return { error: BACKUP_MESSAGES.restoring }
  const before = startBackup(sql, storage, actor, siteId, 'restore')
  if (!before) return null
  if (!('id' in before)) return before
  const id = crypto.randomUUID()
  sql.exec(`INSERT INTO bak_restores (id, site_id, backup_id, backup_at, before_id, scope, status, step, started_at, actor)
    VALUES (?, ?, ?, ?, ?, ?, 'waiting', 'backup', ?, ?)`, id, siteId, input.backup, backup.finished_at, before.id, input.scope, iso(), actor?.name ?? 'Sistem')
  return getRestore(sql, id)
}

type RestoreRow = Restore & { actor: string }

function finishRestore(sql: SqlStorage, row: RestoreRow, error: string | null) {
  const changed = sql.exec(`UPDATE bak_restores SET status = ?, error = ?, finished_at = ?, step = CASE WHEN ? IS NULL THEN 'done' ELSE step END
    WHERE id = ? AND status IN ('waiting', 'running')`, error ? 'failed' : 'done', error?.slice(0, 500) ?? null, iso(), error, row.id).rowsWritten
  const site = sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', row.site_id).toArray()[0]
  if (changed && site) logActivity(sql, { name: row.actor }, site, 'Pulihkan situs', error ? 'gagal' : 'berhasil', `${SCOPE_LABELS[row.scope]}, backup ${row.backup_at}`, error ?? '')
}

/** The hold of the update jobs that wait for a backup ("Backup dulu"). */
export const updatesHold = (backupId: string) => `backup:${backupId}`

/**
 * Called when a backup ends (jobs.ts): the updates held for it run, or end without touching the site when the backup
 * failed; a restore waiting on it starts, or fails without touching the site (TC-39). Runs inside a write.
 */
export function backupEnded(sql: SqlStorage, storage: DurableObjectStorage, backupId: string, ok: boolean) {
  if (ok) releaseHeld(sql, storage, updatesHold(backupId))
  else {
    for (const siteId of new Set(failHeld(sql, updatesHold(backupId), BACKUP_MESSAGES.updatesHeld))) {
      const site = sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', siteId).toArray()[0]
      if (site) logActivity(sql, null, site, 'Mulai pembaruan', 'gagal', '', BACKUP_MESSAGES.updatesHeld)
    }
  }
  const row = sql.exec<RestoreRow>("SELECT * FROM bak_restores WHERE before_id = ? AND status = 'waiting'", backupId).toArray()[0]
  if (!row) return
  if (!ok) return finishRestore(sql, row, BACKUP_MESSAGES.beforeFailed)
  sql.exec("UPDATE bak_restores SET status = 'running', step = 'check' WHERE id = ?", row.id)
  const payload: Payload = { restore: row.id, backup: row.backup_id, scope: row.scope, needs: [], attempt: 0, actor: row.actor }
  enqueueJob(sql, storage, { siteId: row.site_id, kind: 'restore', payload })
}

const failed = (error: string): JobOutcome => ({ status: 'failed', result: { error } })

/** A job of kind `restore`: one call of the connector's `restore_step`. */
async function restoreJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as Payload
  const read = await ctx.write(() => ({
    site: keyRow(ctx.sql, null, job.site_id),
    row: ctx.sql.exec<RestoreRow>("SELECT * FROM bak_restores WHERE id = ? AND status = 'running'", payload.restore).toArray()[0] ?? null,
  }))
  if (!read.row) return failed('Pemulihan ini sudah tidak berjalan.')
  const row = read.row
  const fail = async (error: string) => {
    await ctx.write(() => finishRestore(ctx.sql, row, error))
    return failed(error)
  }
  if (!read.site?.ajax_url) return fail(read.site ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound)
  const config = await s3Config(ctx)
  if ('error' in config) return fail(config.error)
  try {
    // URLs are made just before the call and never stored; only the source backup's files and the site's contents.
    const get = (key: string) => presign(config, { method: 'GET', key, expiresIn: URL_SECONDS })
    const folder = backupFolder(job.site_id, payload.backup)
    const urls = []
    for (const need of payload.needs) {
      const key = bucketKey(job.site_id, payload.backup, need)
      if (!key) return fail(BACKUP_MESSAGES.restoreAnswer)
      urls.push({ key: need, url: await get(key) })
    }
    const key = await signingKey(ctx.env.SETTINGS_KEY, read.site.public_key, read.site.private_key_enc)
    const result = await callSite(read.site.ajax_url, job.site_id, key, 'restore_step', {
      restore: payload.restore, backup: payload.backup, scope: payload.scope,
      manifest: await get(`${folder}manifest.json.gz`), index: await get(`${folder}index.json.gz`), urls,
    }, STEP_TIMEOUT_MS)
    if (!result.ok) {
      // A step continues from what the site saved, so one with no answer may be sent again.
      const delay = result.uncertain ? RESTORE_RETRY_DELAYS_MS[payload.attempt] : undefined
      if (delay !== undefined) {
        await ctx.write(() => enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'restore', createdBy: job.created_by, payload: { ...payload, attempt: payload.attempt + 1 }, runAt: Date.now() + delay }))
        return { status: 'failed', result: { error: result.error, retry: true } }
      }
      return fail(result.uncertain ? `${result.error} ${BACKUP_MESSAGES.restoreStopped}` : result.error)
    }
    const answer = parseRestoreAnswer(result.body)
    if (!answer) return fail(BACKUP_MESSAGES.restoreAnswer)
    return ctx.write(() => {
      if (answer.done) {
        finishRestore(ctx.sql, row, null)
        // What the site runs now (plugins, versions) comes from the backup.
        if (!pendingJob(ctx.sql, job.site_id, 'sync')) enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'sync', payload: { actor: payload.actor } })
        return { status: 'done', result: { phase: 'done', placed: answer.placed, deleted: answer.deleted, tables: answer.tables } }
      }
      const running = ctx.sql.exec("UPDATE bak_restores SET step = ? WHERE id = ? AND status = 'running'", answer.phase, row.id).rowsWritten
      if (running) enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'restore', createdBy: job.created_by, payload: { ...payload, needs: answer.need, attempt: 0 } })
      return { status: 'done', result: { phase: answer.phase } }
    })
  } catch (error) {
    console.error(`sitebackup: restore job ${job.id} failed`, error)
    return fail(JOB_MESSAGES.crashed)
  }
}

/** One site call; presigning needs no request. A restore changes the site: a job that times out is not repeated. */
export const RESTORE_KIND: JobKind = {
  requests: 1,
  changes: true,
  run: restoreJob,
  timedOut: (sql, _storage, job) => {
    const payload = JSON.parse(job.payload) as Payload
    const row = sql.exec<RestoreRow>("SELECT * FROM bak_restores WHERE id = ? AND status = 'running'", payload.restore).toArray()[0]
    if (row) finishRestore(sql, row, `Pemulihan berhenti tanpa jawaban dari situs. ${BACKUP_MESSAGES.restoreStopped}`)
  },
}
