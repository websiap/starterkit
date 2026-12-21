// A backup as jobs on the sites plugin's queue (src/features/sites/jobs.ts), one signed call each: the connector's
// `backup_step` until it is done, then the check that the bucket holds everything (TC-36). Design:
// docs/jagawp/phases/F5-backup.md. A step only reads the site, so one with no answer is tried again, three times at most.
import type { RpcContext } from '@/server/plugin'
import { compareVersions, SITE_MESSAGES, type Actor } from '@/features/sites/contract'
import { enqueueJob, JOB_MESSAGES, type JobKind, type JobOutcome, type JobRow } from '@/features/sites/jobs'
import { signingKey } from '@/features/sites/keys'
import { callSite } from '@/features/sites/remote'
import { canManage, keyRow, logActivity, storedSnapshot } from '@/features/sites/store'
import { getSetting } from '@/features/settings/server'
import { BACKUP_MESSAGES, BACKUP_MIN, GB, parseStepAnswer, type Backup, type BackupKind, type SiteBackups, type StepAnswer } from './contract'
import { backupFolder, BadAnswer, completeUploads, listSite, presignNeeds, requiredObjects, S3Error, type Required, type Uploads } from './run'
import { presign } from './s3'
import { pruneWaiting, queuePrune } from './prune'
import { readSchedule } from './schedule'
import { backupEnded, restoreActive, siteRestores } from './restore'
import { s3Config } from './server'

/** How long the Worker waits for one step: the connector works 20 s, then finishes the uploads it started. */
const STEP_TIMEOUT_MS = 120_000
const RETRIES = 3
const RETRY_DELAY_MS = 30_000

type StepPayload = { backup: string; stage: 'step'; needs: StepAnswer['need']; completed: string[]; uploads: Uploads; attempt: number; actor: string }
type VerifyPayload = { backup: string; stage: 'verify'; required: Required | null; token: string | null; used: number; actor: string; answer: Pick<StepAnswer, 'files' | 'bytes' | 'db_bytes' | 'new_bytes' | 'skipped_count'> }
type Payload = StepPayload | VerifyPayload

const iso = (ms = Date.now()) => new Date(ms).toISOString()

/** The latest finished backup's index, which says what the bucket already holds; null before a site's first backup. */
function latestIndex(sql: SqlStorage, siteId: number): string | null {
  const id = sql.exec<{ id: string }>("SELECT id FROM bak_backups WHERE site_id = ? AND status = 'done' ORDER BY finished_at DESC LIMIT 1", siteId).toArray()[0]?.id
  return id ? `${backupFolder(siteId, id)}index.json.gz` : null
}

const usedBytes = (sql: SqlStorage) => sql.exec<{ used: number }>('SELECT coalesce(sum(used_bytes), 0) AS used FROM bak_sites').one().used

export function getBackup(sql: SqlStorage, id: string): Backup | null {
  return sql.exec<Backup>('SELECT * FROM bak_backups WHERE id = ?', id).toArray()[0] ?? null
}

/** A site's backups, newest first, and what they use in the bucket. Null for a site the actor may not see. */
export function siteBackups(sql: SqlStorage, actor: Actor | null, siteId: number): SiteBackups | null {
  if (!canManage(actor) || !sql.exec('SELECT 1 FROM sit_sites WHERE id = ?', siteId).toArray().length) return null
  const row = sql.exec<{ used_bytes: number }>('SELECT used_bytes FROM bak_sites WHERE site_id = ?', siteId).toArray()[0]
  const site = sql.exec<{ url: string | null }>('SELECT url FROM sit_sites WHERE id = ?', siteId).one()
  const snapshot = storedSnapshot(sql, siteId)?.snapshot
  return {
    backups: sql.exec<Backup>('SELECT * FROM bak_backups WHERE site_id = ? ORDER BY started_at DESC LIMIT 50', siteId).toArray(),
    restores: siteRestores(sql, siteId),
    url: site.url,
    usedBytes: row?.used_bytes ?? 0,
    supported: !!snapshot && compareVersions(snapshot.connector, BACKUP_MIN) >= 0,
    schedule: readSchedule(sql, siteId),
    keep: getSetting(sql, 'sitebackup.keep'),
  }
}

/**
 * Starts a backup of a site (Backup sekarang, a schedule, "Backup dulu", a restore). Null for a site the actor may not
 * see; `{ error }` when it cannot start. Runs inside a write.
 */
export function startBackup(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor | null, siteId: number, kind: BackupKind): Backup | { error: string } | null {
  if (!canManage(actor)) return null
  const site = sql.exec<{ status: string; ajax_url: string | null }>('SELECT status, ajax_url FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (!site) return null
  if (site.status !== 'connected' || !site.ajax_url) return { error: SITE_MESSAGES.notConnected }
  const snapshot = storedSnapshot(sql, siteId)?.snapshot
  if (!snapshot || compareVersions(snapshot.connector, BACKUP_MIN) < 0) return { error: BACKUP_MESSAGES.unsupported }
  const configured = ['sitebackup.endpoint', 'sitebackup.bucket', 'sitebackup.accessKey'].every(key => (getSetting(sql, key as 'sitebackup.endpoint') as string).trim())
    && sql.exec("SELECT 1 FROM settings WHERE key = 'sitebackup.secretKey'").toArray().length > 0
  if (!configured) return { error: BACKUP_MESSAGES.notConfigured }
  if (usedBytes(sql) >= getSetting(sql, 'sitebackup.limitGb') * GB) return { error: BACKUP_MESSAGES.full }
  if (sql.exec("SELECT 1 FROM bak_backups WHERE site_id = ? AND status = 'running'", siteId).toArray().length) return { error: BACKUP_MESSAGES.running }
  // A backup during a restore would copy a site half restored.
  if (restoreActive(sql, siteId)) return { error: BACKUP_MESSAGES.restoring }
  // Retention deletes what no kept backup uses: a backup comparing with an index it is changing could count on deleted content.
  if (pruneWaiting(sql, siteId)) return { error: BACKUP_MESSAGES.pruning }
  const id = crypto.randomUUID()
  sql.exec("INSERT INTO bak_backups (id, site_id, kind, status, step, started_at) VALUES (?, ?, ?, 'running', 'list', ?)", id, siteId, kind, iso())
  sql.exec('INSERT OR IGNORE INTO bak_sites (site_id) VALUES (?)', siteId)
  const payload: StepPayload = { backup: id, stage: 'step', needs: [], completed: [], uploads: {}, attempt: 0, actor: actor?.name ?? 'Sistem' }
  enqueueJob(sql, storage, { siteId, kind: 'backup', createdBy: actor?.id ?? null, payload })
  return getBackup(sql, id)
}

/** Ends a backup as failed and logs it; a restore waiting on it does not start. Runs inside a write. */
function failBackup(sql: SqlStorage, storage: DurableObjectStorage, siteId: number, payload: Payload, error: string) {
  const changed = sql.exec("UPDATE bak_backups SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status = 'running'", error.slice(0, 500), iso(), payload.backup).rowsWritten
  const site = sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (changed && site) logActivity(sql, { name: payload.actor }, site, 'Backup situs', 'gagal', '', error)
  if (changed) backupEnded(sql, storage, payload.backup, false)
}

const failed = (error: string): JobOutcome => ({ status: 'failed', result: { error } })

/** A job of kind `backup`: one step of the connector, or one page of the final check. */
async function backupJob(ctx: RpcContext, job: JobRow): Promise<JobOutcome> {
  const payload = JSON.parse(job.payload) as Payload
  const read = await ctx.write(() => ({
    site: keyRow(ctx.sql, null, job.site_id),
    backup: getBackup(ctx.sql, payload.backup),
    index: latestIndex(ctx.sql, job.site_id),
  }))
  if (!read.backup || read.backup.status !== 'running') return failed('Backup ini sudah tidak berjalan.')
  const fail = async (error: string) => {
    await ctx.write(() => failBackup(ctx.sql, ctx.storage, job.site_id, payload, error))
    return failed(error)
  }
  if (!read.site?.ajax_url) return fail(read.site ? SITE_MESSAGES.notEnrolled : SITE_MESSAGES.notFound)
  const config = await s3Config(ctx)
  if ('error' in config) return fail(config.error)
  try {
    return payload.stage === 'step' ? await step(ctx, job, payload, read.site, read.index, config, fail) : await verify(ctx, job, payload, config, fail)
  } catch (error) {
    // Whatever went wrong, the backup ends with a reason: a job left running would hold the site's queue.
    if (error instanceof S3Error) return fail(error.message)
    if (error instanceof BadAnswer) return fail(BACKUP_MESSAGES.badAnswer)
    console.error(`sitebackup: job ${job.id} failed`, error)
    if (error instanceof TypeError && /network|connect|fetch/i.test(error.message)) return fail(BACKUP_MESSAGES.unreachable)
    return fail(JOB_MESSAGES.crashed)
  }
}

async function step(ctx: RpcContext, job: JobRow, payload: StepPayload, site: NonNullable<ReturnType<typeof keyRow>>, index: string | null,
  config: Exclude<Awaited<ReturnType<typeof s3Config>>, { error: string }>, fail: (error: string) => Promise<JobOutcome>): Promise<JobOutcome> {
  // URLs are made here, just before the call, and never stored: the payload keeps what was asked for.
  const urls = await presignNeeds(config, job.site_id, payload.backup, payload.needs, payload.uploads)
  const key = await signingKey(ctx.env.SETTINGS_KEY, site.public_key, site.private_key_enc)
  const indexUrl = index ? await presign(config, { method: 'GET', key: index, expiresIn: 900 }) : null
  const result = await callSite(site.ajax_url!, job.site_id, key, 'backup_step', { backup: payload.backup, index: indexUrl, urls, completed: payload.completed }, STEP_TIMEOUT_MS)
  if (!result.ok) {
    if (result.uncertain && payload.attempt + 1 < RETRIES) {
      await ctx.write(() => enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'backup', createdBy: job.created_by, payload: { ...payload, attempt: payload.attempt + 1 }, runAt: Date.now() + RETRY_DELAY_MS }))
      return { status: 'failed', result: { error: result.error, retry: true } }
    }
    return fail(result.error)
  }
  const answer = parseStepAnswer(result.body)
  if (!answer) return fail(BACKUP_MESSAGES.badAnswer)
  const completed = await completeUploads(config, job.site_id, payload.backup, answer.complete, payload.uploads)
  const finished = answer.done && !answer.complete.length
  const next: Payload = finished
    ? { backup: payload.backup, stage: 'verify', required: null, token: null, used: 0, actor: payload.actor, answer }
    : { ...payload, needs: answer.need, completed, attempt: 0 }
  return ctx.write(() => {
    const running = ctx.sql.exec("UPDATE bak_backups SET step = ?, files = ?, bytes = ? WHERE id = ? AND status = 'running'",
      finished ? 'verify' : answer.phase, answer.files, answer.bytes, payload.backup).rowsWritten
    if (running) enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'backup', createdBy: job.created_by, payload: next })
    return { status: 'done', result: { phase: answer.phase } }
  })
}

async function verify(ctx: RpcContext, job: JobRow, payload: VerifyPayload, config: Exclude<Awaited<ReturnType<typeof s3Config>>, { error: string }>,
  fail: (error: string) => Promise<JobOutcome>): Promise<JobOutcome> {
  let required = payload.required
  if (!required) {
    const start = await requiredObjects(config, job.site_id, payload.backup)
    if ('error' in start) return fail(start.error)
    required = start.required
  }
  const page = await listSite(config, job.site_id, required, payload.token)
  const used = payload.used + page.used
  return ctx.write(() => {
    if (!page.done) {
      enqueueJob(ctx.sql, ctx.storage, { siteId: job.site_id, kind: 'backup', createdBy: job.created_by, payload: { ...payload, required, token: page.token, used } })
      return { status: 'done', result: { verified: false } }
    }
    const missing = Object.keys(required).length
    if (missing) {
      failBackup(ctx.sql, ctx.storage, job.site_id, payload, BACKUP_MESSAGES.missing(missing))
      return failed(BACKUP_MESSAGES.missing(missing))
    }
    const now = iso()
    const { answer } = payload
    ctx.sql.exec(`UPDATE bak_backups SET status = 'done', step = 'done', finished_at = ?, files = ?, bytes = ?, db_bytes = ?, new_bytes = ?
      WHERE id = ? AND status = 'running'`, now, answer.files, answer.bytes, answer.db_bytes ?? 0, answer.new_bytes ?? 0, payload.backup)
    ctx.sql.exec('UPDATE bak_sites SET used_bytes = ?, last_done_at = ? WHERE site_id = ?', used, now, job.site_id)
    const site = ctx.sql.exec<{ id: number; name: string }>('SELECT id, name FROM sit_sites WHERE id = ?', job.site_id).one()
    const skipped = answer.skipped_count ? `${answer.skipped_count} file tidak terbaca dan dilewati.` : ''
    logActivity(ctx.sql, { name: payload.actor }, site, 'Backup situs', 'berhasil', '', skipped)
    queuePrune(ctx.sql, ctx.storage, job.site_id)
    backupEnded(ctx.sql, ctx.storage, payload.backup, true)
    return { status: 'done', result: { verified: true } }
  })
}

/** What the queue runs for a backup: one site call, plus up to 4 multipart requests; or 2 reads and up to 10 list pages. */
export const BACKUP_KIND: JobKind = {
  requests: 12,
  changes: false,
  run: backupJob,
  timedOut: (sql, storage, job) => failBackup(sql, storage, job.site_id, JSON.parse(job.payload) as Payload, JOB_MESSAGES.stale),
}
