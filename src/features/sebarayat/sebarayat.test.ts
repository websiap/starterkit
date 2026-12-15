import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { DEFAULT_QCF_FONT_BASE_URL, DEFAULT_SOURCE_CREDIT } from './settings'
import { PUBLIC_LIST_CACHE_CONTROL } from './cache'

describe('sebarayat plugin', () => {
  it('renders public editor shell with embedded public settings', async () => {
    for (const path of ['/', '/video']) {
      const res = await call(path)
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('id="spa-root"')
      expect(html).toContain('id="public-settings"')
      expect(html).toContain(DEFAULT_SOURCE_CREDIT)
    }

    const settingsRes = await call('/api/auth/settings')
    expect(settingsRes.status).toBe(200)
    const settings = (await settingsRes.json()) as Record<string, unknown>
    expect(settings['sebarayat.qcfFontBaseUrl']).toBe(DEFAULT_QCF_FONT_BASE_URL)
    expect(settings['sebarayat.sourceCredit']).toBe(DEFAULT_SOURCE_CREDIT)
  })

  it('serves built-in curated verses and reciters publicly, and records hits', async () => {
    const curRes = await call('/api/sebarayat/curated')
    expect(curRes.status).toBe(200)
    expect(curRes.headers.get('Cache-Control')).toBe(PUBLIC_LIST_CACHE_CONTROL)
    const curBody = (await curRes.json()) as { items: Array<{ id: string; surah: number; fromAyah: number; toAyah: number; theme: string }> }
    expect(curBody.items).toHaveLength(91)
    expect(new Set(curBody.items.map((i) => i.id)).size).toBe(91)
    expect(new Set(curBody.items.map((i) => i.theme)).size).toBe(7)
    for (const item of curBody.items) {
      expect(item.surah).toBeGreaterThanOrEqual(1)
      expect(item.surah).toBeLessThanOrEqual(114)
      expect(item.fromAyah).toBeGreaterThanOrEqual(1)
      expect(item.toAyah).toBeGreaterThanOrEqual(item.fromAyah)
      expect(item.toAyah - item.fromAyah + 1).toBeLessThanOrEqual(10)
    }

    const recRes = await call('/api/sebarayat/reciters')
    expect(recRes.status).toBe(200)
    expect(recRes.headers.get('Cache-Control')).toBe(PUBLIC_LIST_CACHE_CONTROL)
    const recBody = (await recRes.json()) as { items: Array<{ slug: string }> }
    expect(recBody.items.length).toBeGreaterThanOrEqual(6)

    const badHit = await call('/api/sebarayat/hit', { method: 'POST', body: { kind: 'invalid' } })
    expect(badHit.status).toBe(400)

    const okHit = await call('/api/sebarayat/hit', { method: 'POST', body: { kind: 'image_export' } })
    expect(okHit.status).toBe(200)
    const sum = await database(env).sebarayatSummary()
    expect(sum.imageExports).toBe(1)
  })

  it('protects admin routes and supports curated & reciter CRUD + seed', async () => {
    const anon = await call('/api/admin/sebarayat/summary')
    expect(anon.status).toBe(401)

    const { cookie } = await bootstrapAdmin('admin')

    // Seed curated
    const seedCur = await call('/api/admin/sebarayat/curated/seed', { method: 'POST', cookie, body: {} })
    expect(seedCur.status).toBe(200)
    const seedCurBody = (await seedCur.json()) as { inserted: number }
    expect(seedCurBody.inserted).toBeGreaterThanOrEqual(30)

    // Create, update, delete curated
    const createdCur = await call('/api/admin/sebarayat/curated', {
      method: 'POST',
      cookie,
      body: { surah: 1, fromAyah: 1, toAyah: 7, theme: 'doa', title: 'Al-Fatihah', sortOrder: 1, active: true },
    })
    expect(createdCur.status).toBe(201)
    const { item: curItem } = (await createdCur.json()) as { item: { id: string; title: string } }

    const updatedCur = await call(`/api/admin/sebarayat/curated/${curItem.id}`, {
      method: 'PUT',
      cookie,
      body: { surah: 1, fromAyah: 1, toAyah: 7, theme: 'ibadah', title: 'Ummul Kitab', sortOrder: 1, active: true },
    })
    expect(updatedCur.status).toBe(200)

    const deletedCur = await call(`/api/admin/sebarayat/curated/${curItem.id}`, { method: 'DELETE', cookie })
    expect(deletedCur.status).toBe(200)

    // Seed reciters & test duplicate slug 409
    const seedRec = await call('/api/admin/sebarayat/reciters/seed', { method: 'POST', cookie, body: {} })
    expect(seedRec.status).toBe(200)

    const dupRec = await call('/api/admin/sebarayat/reciters', {
      method: 'POST',
      cookie,
      body: { slug: 'alafasy', name: 'Dup', audioBaseUrl: 'https://example.com/audio', quranComId: 7 },
    })
    expect(dupRec.status).toBe(409)

    const newRec = await call('/api/admin/sebarayat/reciters', {
      method: 'POST',
      cookie,
      body: { slug: 'custom-qari', name: 'Qari Kustom', audioBaseUrl: 'https://example.com/audio', quranComId: null },
    })
    expect(newRec.status).toBe(201)
    const { item: recItem } = (await newRec.json()) as { item: { id: string } }

    const delRec = await call(`/api/admin/sebarayat/reciters/${recItem.id}`, { method: 'DELETE', cookie })
    expect(delRec.status).toBe(200)

    // Summary reflects seeded counts
    const sumRes = await call('/api/admin/sebarayat/summary', { cookie })
    expect(sumRes.status).toBe(200)
    const sum = (await sumRes.json()) as { curatedCount: number; reciterCount: number }
    expect(sum.curatedCount).toBeGreaterThanOrEqual(30)
    expect(sum.reciterCount).toBeGreaterThanOrEqual(6)
  })

  it('invalidates DO and public API caches immediately after admin writes', async () => {
    const { cookie } = await bootstrapAdmin('admin')

    // Prime public caches (fallback lists)
    const beforeCur = (await (await call('/api/sebarayat/curated')).json()) as { items: Array<{ id: string; title: string }> }
    expect(beforeCur.items).toHaveLength(91)
    const beforeRec = (await (await call('/api/sebarayat/reciters')).json()) as { items: Array<{ slug: string }> }
    expect(beforeRec.items.length).toBeGreaterThanOrEqual(6)

    // Create one curated verse -> public API immediately reflects DB row instead of stale fallback
    const createdCur = await call('/api/admin/sebarayat/curated', {
      method: 'POST',
      cookie,
      body: { surah: 1, fromAyah: 1, toAyah: 7, theme: 'doa', title: 'Pembuka', sortOrder: 1, active: true },
    })
    expect(createdCur.status).toBe(201)
    const { item: curItem } = (await createdCur.json()) as { item: { id: string } }

    const afterCreateCur = (await (await call('/api/sebarayat/curated')).json()) as { items: Array<{ id: string; title: string }> }
    expect(afterCreateCur.items).toHaveLength(1)
    expect(afterCreateCur.items[0].title).toBe('Pembuka')

    // Update curated verse -> cache invalidated
    const updatedCur = await call(`/api/admin/sebarayat/curated/${curItem.id}`, {
      method: 'PUT',
      cookie,
      body: { surah: 1, fromAyah: 1, toAyah: 7, theme: 'doa', title: 'Ummul Quran', sortOrder: 1, active: true },
    })
    expect(updatedCur.status).toBe(200)
    const afterUpdateCur = (await (await call('/api/sebarayat/curated')).json()) as { items: Array<{ id: string; title: string }> }
    expect(afterUpdateCur.items[0].title).toBe('Ummul Quran')

    // Create custom reciter -> public API immediately reflects DB row
    const createdRec = await call('/api/admin/sebarayat/reciters', {
      method: 'POST',
      cookie,
      body: { slug: 'qari-cache-test', name: 'Qari Cache', audioBaseUrl: 'https://example.com/audio', quranComId: null },
    })
    expect(createdRec.status).toBe(201)
    const afterCreateRec = (await (await call('/api/sebarayat/reciters')).json()) as { items: Array<{ slug: string }> }
    expect(afterCreateRec.items.map((r) => r.slug)).toEqual(['qari-cache-test'])
  })
})
