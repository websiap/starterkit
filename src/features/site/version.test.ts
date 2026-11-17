import { describe, expect, it } from 'vitest'
import { migrations } from '@/server/migrations'
import { call } from '../../../tests/helpers'

describe('GET /api/version', () => {
  it('answers without a session, uncached, with the build and its migrations in order', async () => {
    const response = await call('/api/version')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json<{ usecase: string | null; version: string; commit: string; migrations: string[] }>()
    expect(body.version).toMatch(/^\d+\.\d+\.\d+(-dev)?$/)
    expect(typeof body.commit).toBe('string')
    expect(body.commit.length).toBeGreaterThan(0)
    expect(body.usecase === null || /^[a-z0-9][a-z0-9-]*$/.test(body.usecase)).toBe(true)
    expect(body.migrations).toEqual(migrations.map(migration => migration.name))
  })
})
