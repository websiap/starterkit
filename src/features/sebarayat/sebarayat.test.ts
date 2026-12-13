import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { call } from '../../../tests/helpers'
import { DEFAULT_QCF_FONT_BASE_URL, DEFAULT_SOURCE_CREDIT } from './settings'

describe('sebarayat plugin', () => {
  it('renders public editor shell with embedded public settings', async () => {
    const res = await call('/')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('id="spa-root"')
    expect(html).toContain('id="public-settings"')
    expect(html).toContain(DEFAULT_SOURCE_CREDIT)

    const settingsRes = await call('/api/auth/settings')
    expect(settingsRes.status).toBe(200)
    const settings = (await settingsRes.json()) as Record<string, unknown>
    expect(settings['sebarayat.qcfFontBaseUrl']).toBe(DEFAULT_QCF_FONT_BASE_URL)
    expect(settings['sebarayat.sourceCredit']).toBe(DEFAULT_SOURCE_CREDIT)
  })

  it('records daily hit counters and aggregates summary', async () => {
    const db = database(env)
    expect(await db.sebarayatSummary()).toEqual({
      curatedCount: 0,
      reciterCount: 0,
      imageExports: 0,
      videoExports: 0,
    })

    await db.sebarayatRecordHit('image_export', '2026-12-13')
    await db.sebarayatRecordHit('image_export', '2026-12-13')
    await db.sebarayatRecordHit('video_export', '2026-12-13')

    expect(await db.sebarayatSummary()).toEqual({
      curatedCount: 0,
      reciterCount: 0,
      imageExports: 2,
      videoExports: 1,
    })
  })

  it('serves built-in curated verses publicly when table is empty', async () => {
    const res = await call('/api/sebarayat/curated')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { items: Array<{ surah: number; theme: string; title: string }> }
    expect(body.items.length).toBeGreaterThanOrEqual(30)
    expect(new Set(body.items.map((i) => i.theme)).size).toBe(7)
  })
})
