// Backups (SPEC section 12), the foundation: the bucket's settings, the storage card, and Uji koneksi.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { member } from '@/features/sites/test-helpers'
import { BACKUP_MESSAGES, GB, type BackupOverview } from './contract'
import { endpointProblem } from './settings'
import { fakeS3, S3_SETTINGS, saveStorage } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const overview = async (cookie: string) => (await call('/api/backup', { cookie })).json<BackupOverview>()
const test = (cookie: string) => call('/api/backup/test', { method: 'POST', cookie })

describe('backup storage', () => {
  it('shows the bucket once every setting is there, never the secret', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await overview(cookie)).toEqual({ sites: [], storage: { configured: false, endpoint: '', bucket: '', usedBytes: 0, limitBytes: 9 * GB }, keep: 7 })
    const { 'sitebackup.secretKey': _, ...withoutSecret } = S3_SETTINGS
    await saveStorage(cookie, withoutSecret)
    expect((await overview(cookie)).storage.configured).toBe(false)
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.notConfigured })

    await saveStorage(cookie, { 'sitebackup.secretKey': S3_SETTINGS['sitebackup.secretKey'], 'sitebackup.limitGb': 20, 'sitebackup.keep': 3 })
    const shown = await call('/api/backup', { cookie })
    const text = await shown.text()
    expect(JSON.parse(text)).toEqual({ sites: [], storage: { configured: true, endpoint: 'https://s3.example.test', bucket: 'jagawp-test', usedBytes: 0, limitBytes: 20 * GB }, keep: 3 })
    const settings = await (await call('/api/admin/settings', { cookie })).text()
    for (const body of [text, settings]) expect(body).not.toContain(S3_SETTINGS['sitebackup.secretKey'])
  })

  it('is for admins only', async () => {
    const { cookie } = await bootstrapAdmin()
    const other = await member(cookie)
    expect((await call('/api/backup', { cookie: other })).status).toBe(404)
    expect((await test(other)).status).toBe(404)
    expect((await call('/api/backup')).status).toBe(401)
  })

  it('refuses an endpoint that is not https, has a path, or a bad bucket name', async () => {
    expect(endpointProblem('https://abc.r2.cloudflarestorage.com')).toBeNull()
    expect(endpointProblem('http://localhost:9010')).toBeNull()
    expect(endpointProblem('http://s3.example.com')).toBe('Endpoint harus memakai https://.')
    expect(endpointProblem('https://abc.r2.cloudflarestorage.com/jagawp')).toBe('Tulis alamat endpoint saja, tanpa nama bucket atau path.')
    expect(endpointProblem('abc')).toMatch(/alamat lengkap/)
    const { cookie } = await bootstrapAdmin()
    const refused = await call('/api/admin/settings/sitebackup', { method: 'PUT', cookie, body: { changes: { 'sitebackup.bucket': 'Jagawp_Backup' } } })
    expect(refused.status).toBe(422)
  })
})

describe('Uji koneksi', () => {
  it('writes with a checked Content-MD5, reads back, and deletes', async () => {
    const s3 = fakeS3()
    const { cookie } = await bootstrapAdmin()
    await saveStorage(cookie)
    const response = await test(cookie)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true })
    // The wrong checksum first (refused), then the real one, the read, and the delete; nothing is left behind.
    expect(s3.requests.map(r => [r.method, r.presigned])).toEqual([['PUT', true], ['PUT', true], ['GET', true], ['DELETE', false]])
    expect(s3.requests[0]!.key).toMatch(/^jagawp-test\/[0-9a-f-]{36}$/)
    expect(s3.objects.size).toBe(0)
  })

  it('refuses a store that does not check Content-MD5', async () => {
    const s3 = fakeS3()
    s3.ignoreChecksum = true
    const { cookie } = await bootstrapAdmin()
    await saveStorage(cookie)
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.checksumIgnored })
    expect(s3.objects.size).toBe(0)
  })

  it('says why it failed', async () => {
    const s3 = fakeS3()
    const { cookie } = await bootstrapAdmin()
    await saveStorage(cookie)
    s3.failWith = { status: 403, code: 'InvalidAccessKeyId' }
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.keyRejected })
    s3.failWith = { status: 403, code: 'AccessDenied' }
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.denied })
    s3.failWith = null
    await saveStorage(cookie, { 'sitebackup.bucket': 'other-bucket' })
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.noBucket })
    s3.unreachable = true
    expect(await (await test(cookie)).json()).toEqual({ error: BACKUP_MESSAGES.unreachable })
  })
})
