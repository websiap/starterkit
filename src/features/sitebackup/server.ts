// Backups (SPEC section 12) inside the Durable Object: the bucket's settings and its connection test. The design is in
// docs/jagawp/phases/F5-backup.md.
import type { RpcContext } from '@/server/plugin'
import { getSecret, getSetting } from '@/features/settings/server'
import type { Actor } from '@/features/sites/contract'
import { BACKUP_MESSAGES, GB, s3Problem, type BackupOverview, type BackupSiteRow, type ConnectionTest } from './contract'
import { presign, s3Fetch, type S3Config } from './s3'

export const isAdmin = (actor: Actor | null) => actor?.role === 'admin'

const TIMEOUT_MS = 20_000

/** The bucket's settings without the secret, and whether they are all there. */
function storageSettings(sql: SqlStorage) {
  const endpoint = getSetting(sql, 'sitebackup.endpoint').trim()
  const bucket = getSetting(sql, 'sitebackup.bucket').trim()
  const accessKey = getSetting(sql, 'sitebackup.accessKey').trim()
  const secretSaved = sql.exec("SELECT 1 FROM settings WHERE key = 'sitebackup.secretKey'").toArray().length > 0
  return { endpoint, bucket, accessKey, region: getSetting(sql, 'sitebackup.region').trim() || 'auto', configured: !!(endpoint && bucket && accessKey && secretSaved) }
}

/** The whole configuration, or the reason there is none. Reads the secret, so it runs outside `write`. */
export async function s3Config(ctx: RpcContext): Promise<S3Config | { error: string }> {
  const settings = storageSettings(ctx.sql)
  if (!settings.configured) return { error: BACKUP_MESSAGES.notConfigured }
  let secretKey: string | null
  try {
    secretKey = (await getSecret(ctx.storage, ctx.env, 'sitebackup.secretKey'))?.trim() || null
  } catch {
    return { error: BACKUP_MESSAGES.secretUnreadable }
  }
  if (!secretKey) return { error: BACKUP_MESSAGES.notConfigured }
  return { endpoint: settings.endpoint, region: settings.region, bucket: settings.bucket, accessKey: settings.accessKey, secretKey }
}

export function overview(sql: SqlStorage): BackupOverview {
  const { endpoint, bucket, configured } = storageSettings(sql)
  const used = sql.exec<{ used: number }>('SELECT coalesce(sum(used_bytes), 0) AS used FROM bak_sites').one().used
  const sites = sql.exec<Omit<BackupSiteRow, 'running'> & { running: number }>(`SELECT s.id, s.name, coalesce(b.schedule, 'off') AS schedule, b.next_at, coalesce(b.used_bytes, 0) AS used_bytes,
      l.status AS last_status, coalesce(l.finished_at, l.started_at) AS last_at,
      EXISTS (SELECT 1 FROM bak_backups r WHERE r.site_id = s.id AND r.status = 'running') AS running
    FROM sit_sites s LEFT JOIN bak_sites b ON b.site_id = s.id
    LEFT JOIN bak_backups l ON l.id = (SELECT id FROM bak_backups WHERE site_id = s.id ORDER BY started_at DESC LIMIT 1)
    WHERE s.status != 'pending' ORDER BY s.name COLLATE NOCASE`).toArray().map(row => ({ ...row, running: !!row.running }))
  return {
    sites,
    storage: { configured, endpoint, bucket, usedBytes: used, limitBytes: getSetting(sql, 'sitebackup.limitGb') * GB },
    keep: getSetting(sql, 'sitebackup.keep'),
  }
}

const base64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))

/** MD5 of a body, base64, as Content-MD5 wants it. Workers' WebCrypto has MD5 as an extension. */
export const contentMd5 = async (body: Uint8Array<ArrayBuffer>) => base64(await crypto.subtle.digest('MD5', body))

async function attempt(run: () => Promise<Response>): Promise<Response | { error: string }> {
  try {
    return await run()
  } catch (error) {
    return { error: error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? BACKUP_MESSAGES.timeout : BACKUP_MESSAGES.unreachable }
  }
}

/**
 * Uji koneksi: the path a backup takes. A presigned PUT with a signed Content-MD5 (what the connector does), the same
 * with a wrong checksum (the store must refuse it, or damaged backups would pass), a presigned GET of what was written,
 * then a signed DELETE (the Worker's own requests, as retention makes them). Never throws.
 */
export async function testConnection(config: S3Config): Promise<ConnectionTest> {
  const started = Date.now()
  const key = `jagawp-test/${crypto.randomUUID()}`
  const body: Uint8Array<ArrayBuffer> = new TextEncoder().encode(`Jagawp connection test ${new Date().toISOString()}\n`)
  const md5 = await contentMd5(body)
  const signal = () => AbortSignal.timeout(TIMEOUT_MS)
  const put = async (checksum: string) => fetch(await presign(config, { method: 'PUT', key, expiresIn: 300, headers: { 'content-md5': checksum } }),
    { method: 'PUT', body, headers: { 'content-md5': checksum }, signal: signal() })

  const wrong = await attempt(() => put(base64(new Uint8Array(16).buffer)))
  if ('error' in wrong) return { ok: false, error: wrong.error }
  const wrongBody = await wrong.text()
  if (wrong.ok) {
    await s3Fetch(config, { method: 'DELETE', key }).catch(() => null)
    return { ok: false, error: BACKUP_MESSAGES.checksumIgnored }
  }
  if (wrong.status !== 400) return { ok: false, error: s3Problem(wrong.status, wrongBody) }

  const written = await attempt(() => put(md5))
  if ('error' in written) return { ok: false, error: written.error }
  if (!written.ok) return { ok: false, error: s3Problem(written.status, await written.text()) }

  const read = await attempt(async () => fetch(await presign(config, { method: 'GET', key, expiresIn: 300 }), { signal: signal() }))
  if ('error' in read) return { ok: false, error: read.error }
  const text = await read.text()
  if (!read.ok) return { ok: false, error: s3Problem(read.status, text) }
  if (text !== new TextDecoder().decode(body)) return { ok: false, error: 'Isi objek tes yang dibaca kembali berbeda dari yang ditulis.' }

  const removed = await attempt(() => s3Fetch(config, { method: 'DELETE', key }))
  if ('error' in removed) return { ok: false, error: removed.error }
  if (!removed.ok && removed.status !== 404) return { ok: false, error: s3Problem(removed.status, await removed.text()) }
  return { ok: true, ms: Date.now() - started }
}

/** The Uji koneksi button. Null for anyone but an admin. */
export async function runTest(ctx: RpcContext, actor: Actor | null): Promise<ConnectionTest | null> {
  // The lock first, as every steps method does, before the arguments are looked at.
  if (!await ctx.write(() => isAdmin(actor))) return null
  const config = await s3Config(ctx)
  if ('error' in config) return { ok: false, error: config.error }
  return testConnection(config)
}
