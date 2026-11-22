// The asset lifecycle (docs/donations/DESIGN.md §6, PLAN phase 2 item 3). Runs inside the Durable Object: the rows
// and their authorization live here, the bytes in R2 are reached from the routes and the cleanup job. An asset is
// staged to a random immutable key, registered, then attached under domain authorization; a replaced or removed
// asset is claimed for deletion and its bytes are deleted later by the `asset.cleanup` job — no atomic SQL+R2
// transaction exists, so attach failure leaves a staged object for cleanup and deletion happens only after the
// claim's references are re-checked inside the job. A deletion-claimed (or deleted) object never takes a new
// reference. Retained history (verification documents) is never claimed; backup manifests (phase 10) will add
// their own retention on top.
import { adminActor } from './accounts'
import { keyOfMediaPath, mediaPath } from './files'
import type { DomainError } from './contract'
import { enqueueJob, fenceOf, type Fence, type Job, type JobKind, type JobResult } from './jobs'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>
/** The environment a write needs to arm the job queue: only the effects flag. */
export type EffectsEnv = Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>

const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Tidak ditemukan.', status: 404 }
const conflict = (error: string): DomainError => ({ error, status: 409 })

/** What an asset may be for, and the bucket each purpose lives in (DESIGN §6). */
const PURPOSES: Record<string, 'public' | 'private'> = {
  'campaign-cover': 'public',
  'campaign-story': 'public',
  'profile-photo': 'public',
  'verification-document': 'private',
  'donation-proof': 'private',
}

export type AssetMeta = { purpose: string; contentType: string; size: number; sha256: string; key: string }

export type Asset = { id: number; key: string; bucket: 'public' | 'private'; purpose: string; path: string }

const ASSET_COLUMNS = `id, object_key AS key, bucket, purpose`

const toAsset = (row: { id: number; key: string; bucket: 'public' | 'private'; purpose: string }): Asset =>
  ({ ...row, path: mediaPath(row.key) })

/** Inserts a checked upload as a staged asset row. Callers wrap it in their own transaction where needed. The key
 *  comes from the route, which put the bytes there and deletes them again when the registration fails. */
function insertAsset(sql: SqlStorage, userId: number, meta: AssetMeta, bucket: 'public' | 'private'): Asset {
  const row = sql.exec<{ id: number }>(
    `INSERT INTO donations_assets (bucket, object_key, purpose, content_type, size, sha256, state, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'detached', ?, ?) RETURNING id`,
    bucket, meta.key, meta.purpose, meta.contentType, meta.size, meta.sha256, userId, Date.now()).toArray()[0]
  return toAsset({ id: row.id, key: meta.key, bucket, purpose: meta.purpose })
}

/** The key shape a bucket's object must have: random, immutable, nothing about its owner or content. */
const KEY_SHAPE = /^[a-z]+\/[0-9a-f-]{36}$/
const keyOk = (key: string, bucket: 'public' | 'private') => KEY_SHAPE.test(key) && key.startsWith(`${bucket}/`)

/** Registers a checked upload as a staged asset. The bytes are already in R2; the caller deletes them if this
 *  fails. A staged asset that no reference ever takes is deleted by the cleanup job after the grace. */
export function stageAsset(storage: Storage, userId: number, meta: AssetMeta, env: EffectsEnv): Asset | DomainError {
  const bucket = PURPOSES[meta.purpose]
  if (!bucket) return badInput('Jenis aset tidak dikenal.')
  if (!keyOk(meta.key, bucket)) return badInput('Kunci aset tidak valid.')
  return storage.transactionSync(() => {
    const staged = insertAsset(storage.sql, userId, meta, bucket)
    enqueueCleanup(storage, fenceOf(storage.sql, env), staged.id, 'stage', Date.now() + CLEANUP_GRACE_MS)
    return staged
  })
}

const attach = (sql: SqlStorage, assetId: number, now: number) =>
  sql.exec("UPDATE donations_assets SET state = 'attached', attached_at = ? WHERE id = ?", now, assetId)

/**
 * Claims an asset for deletion when nothing references it anymore. References are the live covers, the /media/
 * paths inside any campaign's story (a clone shares its original's images), the profile photos, and the retained
 * verification documents — which are therefore never claimed. Returns whether the claim was made.
 */
export function claimIfUnreferenced(sql: SqlStorage, assetId: number, now: number): boolean {
  const row = sql.exec<{ key: string; deleted_at: number | null }>('SELECT object_key AS key, deleted_at FROM donations_assets WHERE id = ?', assetId).toArray()[0]
  if (!row || row.deleted_at !== null) return false
  // instr, not LIKE: the path in a story is exact, and SQLite refuses long LIKE patterns.
  const path = mediaPath(row.key)
  const referenced =
    sql.exec<{ n: number }>(`SELECT
      (SELECT count(*) FROM donations_campaigns WHERE cover_asset_id = ? OR instr(story, ?) > 0) +
      (SELECT count(*) FROM donations_parties WHERE photo_asset_id = ?) +
      (SELECT count(*) FROM donations_verification_documents WHERE asset_id = ?) AS n`,
      assetId, path, assetId, assetId).one().n
  if (referenced > 0) return false
  sql.exec('UPDATE donations_assets SET deletion_claimed_at = ? WHERE id = ? AND deletion_claimed_at IS NULL', now, assetId)
  return true
}

/** Attaches a staged public asset as a campaign's cover, claiming the previous cover if nothing else uses it. */
export function attachCampaignCover(storage: Storage, userId: number, campaignId: number, meta: AssetMeta, env: EffectsEnv): { path: string } | DomainError {
  if (PURPOSES[meta.purpose] !== 'public' || !keyOk(meta.key, 'public')) return badInput('Jenis aset tidak dikenal.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', campaignId).toArray()[0]) return missing
    const staged = insertAsset(sql, userId, meta, 'public')
    const now = Date.now()
    const previous = sql.exec<{ cover_asset_id: number | null }>('SELECT cover_asset_id FROM donations_campaigns WHERE id = ?', campaignId).toArray()[0].cover_asset_id
    sql.exec('UPDATE donations_campaigns SET cover_asset_id = ?, updated_at = ?, updated_by = ? WHERE id = ?', staged.id, now, userId, campaignId)
    attach(sql, staged.id, now)
    if (previous !== null && claimIfUnreferenced(sql, previous, now)) enqueueCleanup(storage, fenceOf(sql, env), previous, 'claim', now + CLEANUP_GRACE_MS)
    return { path: staged.path }
  })
}

/** Attaches a staged public asset as the member's own profile photo, claiming the previous one if nothing else uses it. */
export function attachProfilePhoto(storage: Storage, userId: number, meta: AssetMeta, env: EffectsEnv): { path: string } | DomainError {
  if (PURPOSES[meta.purpose] !== 'public' || !keyOk(meta.key, 'public')) return badInput('Jenis aset tidak dikenal.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const party = sql.exec<{ id: number }>('SELECT id FROM donations_parties WHERE user_id = ?', userId).toArray()[0]
    if (!party) return missing
    const staged = insertAsset(sql, userId, meta, 'public')
    const now = Date.now()
    const previous = sql.exec<{ photo_asset_id: number | null }>('SELECT photo_asset_id FROM donations_parties WHERE id = ?', party.id).toArray()[0].photo_asset_id
    sql.exec('UPDATE donations_parties SET photo_asset_id = ? WHERE id = ?', staged.id, party.id)
    attach(sql, staged.id, now)
    if (previous !== null && claimIfUnreferenced(sql, previous, now)) enqueueCleanup(storage, fenceOf(sql, env), previous, 'claim', now + CLEANUP_GRACE_MS)
    return { path: staged.path }
  })
}

/** The /media/ paths inside sanitized rich text. */
export const mediaPathsOf = (html: string): string[] => [...html.matchAll(/\/api\/media\/public\/[0-9a-f-]{36}/g)].map(match => match[0])

/**
 * Reconciles a campaign's story with its images, inside the story save's transaction: every /media/ path the new
 * story names becomes an attached asset (the upload staged it), and a story image no campaign names anymore is
 * claimed. Unknown paths are left alone: the media route answers 404 for them.
 */
export function reconcileStoryImages(storage: Storage, userId: number, html: string, env: EffectsEnv) {
  const sql = storage.sql
  const now = Date.now()
  const paths = new Set(mediaPathsOf(html))
  for (const path of paths) {
    const key = keyOfMediaPath(path)
    if (!key) continue
    const row = sql.exec<{ id: number; state: string; attached_at: number | null; deletion_claimed_at: number | null; deleted_at: number | null; purpose: string; bucket: string }>(
      'SELECT id, state, attached_at, deletion_claimed_at, deleted_at, purpose, bucket FROM donations_assets WHERE object_key = ?', key).toArray()[0]
    if (!row || row.deleted_at !== null || row.bucket !== 'public') continue
    if (row.state === 'detached' && row.attached_at === null && row.deletion_claimed_at === null && (row.purpose === 'campaign-story' || row.purpose === 'campaign-cover')) {
      attach(sql, row.id, now)
    }
  }
  const named = [...paths].map(path => keyOfMediaPath(path)).filter((key): key is string => key !== null)
  const placeholders = named.map(() => '?').join(', ') || "''"
  const orphans = sql.exec<{ id: number }>(
    `SELECT id FROM donations_assets WHERE purpose = 'campaign-story' AND state = 'attached' AND deleted_at IS NULL
     AND object_key NOT IN (${placeholders})
     AND id NOT IN (SELECT cover_asset_id FROM donations_campaigns WHERE cover_asset_id IS NOT NULL)
     AND id NOT IN (SELECT photo_asset_id FROM donations_parties WHERE photo_asset_id IS NOT NULL)
     AND id NOT IN (SELECT asset_id FROM donations_verification_documents)`, ...named).toArray()
  for (const orphan of orphans) {
    if (claimIfUnreferenced(sql, orphan.id, now)) enqueueCleanup(storage, fenceOf(sql, env), orphan.id, 'claim', now + CLEANUP_GRACE_MS)
  }
}

/** The public asset a /media/ path may serve, or null: private keys are never served through the media route. */
export function publicMedia(sql: SqlStorage, path: string): { key: string; type: string; size: number } | null {
  const key = keyOfMediaPath(path)
  if (!key) return null
  const row = sql.exec<{ key: string; type: string; size: number }>(
    'SELECT object_key AS key, content_type AS type, size FROM donations_assets WHERE object_key = ? AND bucket = \'public\' AND deleted_at IS NULL', key).toArray()[0]
  return row ?? null
}

/** How long a claim (or an abandoned upload) waits before the cleanup job deletes its bytes. */
export const CLEANUP_GRACE_MS = 7 * 24 * 60 * 60 * 1000

/** Enqueues the asset's cleanup: at the claim's grace end, or an abandoned upload's TTL end. One job per asset and
 *  reason, so a later claim enqueues its own even if an earlier staged-cleanup run already found nothing to do. */
export function enqueueCleanup(storage: Storage, fence: Fence, assetId: number, reason: 'stage' | 'claim', dueAt: number) {
  enqueueJob(storage, fence, ASSET_CLEANUP, { key: `asset:${assetId}:${reason}`, dueAt, entity: String(assetId), payload: { reason } })
}

/** The cleanup job (DESIGN §6): deletes the bytes of a due asset, after re-checking its references inside the lock.
 *  Destructive: the operational backup's dispatch pause holds it back, and it never runs outside restored SQL —
 *  a restored database must not delete objects the restored rows still name. The row is marked deleted before the
 *  bytes go, so an attach racing the cleanup sees the asset gone; a failed R2 delete leaves orphaned bytes for the
 *  phase 10 reconciliation, never a dangling reference. */
export const ASSET_CLEANUP: JobKind = {
  name: 'asset.cleanup',
  effect: 'destructive',
  async run(job: Job, { env, sql, write }): Promise<JobResult> {
    const assetId = Number(job.entity)
    if (!Number.isSafeInteger(assetId) || assetId <= 0) return { fail: 'Aset tidak dikenal.' }
    const due = await write(() => takeForDeletion(sql, assetId, Date.now()))
    if (!due) return { done: true }
    await (due.bucket === 'public' ? env.PUBLIC_FILES : env.PRIVATE_FILES).delete(due.key)
    return { done: true }
  },
}

/**
 * Marks a due asset deleted — before its bytes go, so an attach racing the cleanup sees it gone — and answers
 * whether it was due. The job deletes the bytes after this says yes; if that delete fails, the row stays a
 * tombstone and the bytes wait for the phase 10 reconciliation.
 */
export function takeForDeletion(sql: SqlStorage, assetId: number, now: number): { bucket: 'public' | 'private'; key: string } | null {
  const row = sql.exec<{ bucket: 'public' | 'private'; key: string; state: string; attached_at: number | null; deletion_claimed_at: number | null; created_at: number; deleted_at: number | null }>(
    'SELECT bucket, object_key AS key, state, attached_at, deletion_claimed_at, created_at, deleted_at FROM donations_assets WHERE id = ?', assetId).toArray()[0]
  if (!row || row.deleted_at !== null) return null
  const claimedDue = row.deletion_claimed_at !== null && now - row.deletion_claimed_at >= CLEANUP_GRACE_MS
  const stagedAbandoned = row.state === 'detached' && row.attached_at === null && row.deletion_claimed_at === null && now - row.created_at >= CLEANUP_GRACE_MS
  if (!claimedDue && !stagedAbandoned) return null
  // Re-check the references at deletion time: the claim's grace is exactly the window a mistake would need.
  // instr, not LIKE: the path in a story is exact, and SQLite refuses long LIKE patterns.
  const path = mediaPath(row.key)
  const referenced =
    sql.exec<{ n: number }>(`SELECT
      (SELECT count(*) FROM donations_campaigns WHERE cover_asset_id = ? OR instr(story, ?) > 0) +
      (SELECT count(*) FROM donations_parties WHERE photo_asset_id = ?) +
      (SELECT count(*) FROM donations_verification_documents WHERE asset_id = ?) AS n`,
      assetId, path, assetId, assetId).one().n
  if (referenced > 0) return null
  sql.exec('UPDATE donations_assets SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL', now, assetId)
  return { bucket: row.bucket, key: row.key }
}
