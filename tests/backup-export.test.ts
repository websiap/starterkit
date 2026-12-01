import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { backupFileName } from '@/features/backup/dump'
import { EXPORT_MAX_LIFETIME, startBackupExport } from '@/features/backup/server'
import { lockOf } from '@/server/db'
import { bootstrapAdmin, call } from './helpers'

// The test Worker has no BACKUP_EXPORT_CODE (it is not in .dev.vars.example), so the export runs inside the object
// with an explicit expected code.
const main = () => env.DB.get(env.DB.idFromName('main'))
const codeExpiring = (inMs: number, fill = 'e') => `${Math.floor((Date.now() + inMs) / 1000)}.${fill.repeat(64)}`
const CODE = codeExpiring(10 * 60 * 1000)
const INVALID = { error: 'Kode backup salah, sudah dipakai, atau kedaluwarsa.', status: 403 }
const decoder = new TextDecoder()

/** The dump as text, or the error; read inside the object, where the stream lives. */
const exportWith = (given: unknown, expected: string | null = CODE) =>
  runInDurableObject(main(), async (instance, state) => {
    const result = await startBackupExport(state.storage, lockOf(instance), expected ?? undefined, given)
    if ('error' in result) return result
    let text = ''
    const reader = result.stream.getReader()
    for (let next = await reader.read(); !next.done; next = await reader.read()) text += decoder.decode(next.value, { stream: true })
    return { text, fileName: result.fileName }
  })

describe('backup export with a code', () => {
  it('streams one full backup for the Worker\'s code, then refuses the same code', async () => {
    await bootstrapAdmin()
    const first = await exportWith(CODE)
    if ('error' in first) throw new Error(first.error)
    expect(first.fileName).toBe(backupFileName(APP_NAME, new Date(), 'full').replace(/\d{8}-\d{6}/, first.fileName.match(/\d{8}-\d{6}/)![0]))
    expect(first.text).toContain('INSERT INTO "users"')
    expect(first.text).toContain('kode backup (Cloudflare)')
    expect(first.text).not.toContain(CODE) // only its hash is kept, in a table whose rows are left out
    expect(first.text.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(await exportWith(CODE)).toEqual(INVALID)
  })

  it('refuses a wrong, expired, too long-lived, or malformed code, and any code while the Worker has none', async () => {
    expect(await exportWith(codeExpiring(10 * 60 * 1000, 'f'))).toEqual(INVALID)
    expect(await exportWith(null)).toEqual(INVALID)
    expect(await exportWith(CODE, null)).toEqual(INVALID)
    const expired = codeExpiring(-1000)
    expect(await exportWith(expired, expired)).toEqual(INVALID)
    const tooLong = codeExpiring(EXPORT_MAX_LIFETIME + 60_000)
    expect(await exportWith(tooLong, tooLong)).toEqual(INVALID)
    const malformed = `${Math.floor(Date.now() / 1000) + 600}.short`
    expect(await exportWith(malformed, malformed)).toEqual(INVALID)
  })

  it('accepts a code with surrounding spaces', async () => {
    const result = await exportWith(` ${CODE} `)
    expect('error' in result).toBe(false)
  })

  it('answers 404 at /api/backup/export while the Worker has no code, and advertises the capability', async () => {
    const response = await call(`/api/backup/export?code=${encodeURIComponent(CODE)}`)
    expect(response.status).toBe(404)
    expect((await (await call('/api/version')).json<{ capabilities: string[] }>()).capabilities).toContain('backup-export')
  })
})
