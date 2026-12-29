// Plays the dashboard's side of backups and restores against the local S3 server (RustFS, wordpress/dev), with the
// same functions the Durable Object uses (src/features/sitebackup/run.ts). Shared by tests/backup.ts and tests/restore.ts.
import { buildCommand, type Command } from '../../../src/features/sites/protocol'
import { backupFolder, bucketKey, completeUploads, presignNeeds, siteFolder, URL_SECONDS, type Need, type Uploads } from '../../../src/features/sitebackup/run'
import { presign, s3Fetch, type S3Config } from '../../../src/features/sitebackup/s3'
import { send, SITE } from './harness'

export const S3: S3Config = { endpoint: 'http://localhost:9010', region: 'us-east-1', bucket: 'jagawp-test', accessKey: 'jagawplocal', secretKey: 'jagawplocalsecret' }

export type BackupAnswer = { phase: string; need: Need[]; complete: { key: string; etags: string[] }[]; done: boolean; files: number; bytes: number; objects?: { key: string; size: number }[]; new_bytes?: number; db_bytes?: number; skipped_count?: number }

/** One whole backup, as the dashboard's jobs would run it. Returns the last answer and the number of steps. */
export async function backup(key: CryptoKey, index: string | null) {
  const id = crypto.randomUUID()
  const uploads: Uploads = {}
  let urls: unknown[] = []
  let completed: string[] = []
  const indexUrl = index ? await presign(S3, { method: 'GET', key: index, expiresIn: 900 }) : null
  for (let step = 1; step <= 200; step++) {
    const result = await send(key, buildCommand(SITE, 'backup_step', { backup: id, index: indexUrl, urls, completed }))
    if (result.status !== 200) return { id, step, answer: null, error: result.body }
    const answer = result.body as unknown as BackupAnswer
    completed = await completeUploads(S3, SITE, id, answer.complete, uploads)
    if (answer.done && !answer.complete.length) return { id, step, answer, error: null }
    urls = await presignNeeds(S3, SITE, id, answer.need, uploads)
  }
  return { id, step: 200, answer: null, error: 'too many steps' }
}

export type RestoreAnswer = { phase: string; done: boolean; need: { key: string }[]; signed: boolean; objects: number; fetched: number; tables: number; placed: number; deleted: number }

/** One whole restore of a backup, as the dashboard's restore jobs would run it. `between` runs before each next step, with the last call. */
export async function restore(key: CryptoKey, backupId: string, scope: 'both' | 'db' | 'files', between?: (answer: RestoreAnswer, last: Command) => Promise<void>) {
  const id = crypto.randomUUID()
  const get = (bucketPath: string) => presign(S3, { method: 'GET', key: bucketPath, expiresIn: URL_SECONDS })
  const folder = backupFolder(SITE, backupId)
  let needs: string[] = []
  for (let step = 1; step <= 500; step++) {
    const urls = await Promise.all(needs.map(async need => ({ key: need, url: await get(bucketKey(SITE, backupId, need)!) })))
    const command = buildCommand(SITE, 'restore_step', {
      restore: id, backup: backupId, scope, manifest: await get(`${folder}manifest.json.gz`), index: await get(`${folder}index.json.gz`), urls,
    })
    const result = await send(key, command)
    if (result.status !== 200) return { id, step, answer: null, error: result.body }
    const answer = result.body as unknown as RestoreAnswer
    if (answer.done) return { id, step, answer, error: null }
    needs = answer.need.map(n => n.key)
    await between?.(answer, command)
  }
  return { id, step: 500, answer: null, error: 'too many steps' }
}

export async function emptyBucket() {
  const made = await s3Fetch(S3, { method: 'PUT', key: '' })
  if (![200, 409].includes(made.status)) throw new Error(`bucket: ${made.status}`)
  for (;;) {
    const xml = await (await s3Fetch(S3, { method: 'GET', key: '', query: { 'list-type': '2', prefix: siteFolder(SITE) } })).text()
    const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(m => m[1]!)
    if (!keys.length) return
    await Promise.all(keys.map(key => s3Fetch(S3, { method: 'DELETE', key })))
  }
}
