// What the Tim CS may not do outside `/api/admin/`, where the starter does not check the role for us.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { saveTelegram } from './testing'

const ROUTES = import.meta.glob<Record<string, unknown>>('./routes/api/sapabot/**/*.ts', { eager: true })
/** Every write outside `/api/admin/`, with an id that nobody has. */
const WRITES = Object.entries(ROUTES).flatMap(([file, route]) => ['POST', 'PUT', 'PATCH', 'DELETE'].filter(method => method in route)
  .map(method => `${method} ${file.slice('./routes'.length).replace(/(\/index)?\.ts$/, '').replace('[id]', '999')}`)).sort()
const OWNER_ONLY: Record<string, string> = {
  'POST /api/sapabot/agent/tools/toggle': 'mengubah ini',
  'POST /api/sapabot/campaigns/send': 'mengirim kampanye',
  'POST /api/sapabot/improvements/999/apply': 'menerapkan usulan',
  'POST /api/sapabot/improvements/999/dismiss': 'mengabaikan usulan',
  'POST /api/sapabot/improvements/lessons/remove': 'menghapus aturan bot',
  'POST /api/sapabot/improvements/run': 'mencari perbaikan',
  'POST /api/sapabot/insights/analyze': 'menjalankan analisis',
  'POST /api/sapabot/kb/reindex': 'menyinkronkan pencarian makna',
  'PUT /api/sapabot/improvements/autonomy': 'mengubah ini',
}

describe('writes outside /api/admin', () => {
  let owner = '', staff = ''
  let fetched: string[] = []
  beforeEach(async () => {
    fetched = []
    vi.stubGlobal('fetch', async (url: RequestInfo | URL) => { fetched.push(String(url)); return Response.json({ ok: true, result: {} }) })
    owner = (await bootstrapAdmin()).cookie
    staff = await accountSession(owner)
  })
  afterEach(() => vi.unstubAllGlobals())
  const write = (route: string, cookie?: string, body: unknown = {}) => {
    const [method, path] = route.split(' ')
    return call(path!, { method, cookie, body })
  }

  it('are refused to the Tim CS in plain words for exactly these, and to nobody else', async () => {
    expect(WRITES.length).toBeGreaterThan(30)
    const refused: Record<string, string> = {}
    for (const route of WRITES) {
      expect([route, (await write(route)).status]).toEqual([route, 401])
      const answer = await write(route, staff)
      if (answer.status === 403) refused[route] = (await answer.json<{ error: string }>()).error
      expect([route, (await write(route, owner)).status]).not.toEqual([route, 403])
    }
    expect(refused).toEqual(Object.fromEntries(Object.entries(OWNER_ONLY).map(([route, action]) => [route, `Hanya Pemilik yang bisa ${action}.`])))
  })

  it('leave the proposals and lessons to the Pemilik; the Tim CS reads them', async () => {
    const db = database(env)
    const [kb, lesson] = [
      await db.sapabotCreateSuggestion({ kind: 'kb_entry', fingerprint: 'a', title: 'COD', payload: { title: 'COD', content: 'Bisa COD.' } }),
      await db.sapabotCreateSuggestion({ kind: 'leccion', fingerprint: 'b', title: 'Sebut jam buka.', payload: { lesson: 'Sebut jam buka.' } }),
    ]
    await db.sapabotSaveLessons(['Sapa dulu.'])
    const state = async () => (await call('/api/sapabot/improvements', { cookie: staff })).json<{ suggestions: { id: string; status: string }[]; lessons: string[] }>()
    const apply = `POST /api/sapabot/improvements/${lesson}/apply`, dismiss = `POST /api/sapabot/improvements/${kb}/dismiss`, remove = 'POST /api/sapabot/improvements/lessons/remove'
    const before = await state()
    expect(before.suggestions).toHaveLength(2)
    for (const [route, body] of [[apply], [dismiss], [remove, { lesson: 'Sapa dulu.' }]] as const) expect((await write(route, staff, body)).status).toBe(403)
    expect(await state()).toEqual(before)

    for (const [route, body] of [[apply], [dismiss], [remove, { lesson: 'Sapa dulu.' }]] as const) expect((await write(route, owner, body)).status).toBe(200)
    const after = await state()
    expect(after.lessons).toEqual(['Sebut jam buka.'])
    expect(Object.fromEntries(after.suggestions.map(s => [s.id, s.status]))).toEqual({ [kb!]: 'dismissed', [lesson!]: 'applied' })
  })

  it('send a campaign for the Pemilik only; the Tim CS reads what was sent', async () => {
    await saveTelegram('123:XYZ')
    const db = database(env)
    const conversation = await db.sapabotGetOrCreateConv('telegram', '9001', 'Bayu')
    await db.sapabotAppendMessage({ conversationId: conversation.id, role: 'user', content: 'Halo' })
    fetched = []
    const promo = { segmentId: 'telegram_all', campaignKey: 'promo', messageText: 'Diskon!' }
    const send = 'POST /api/sapabot/campaigns/send'
    expect((await write(send, staff, promo)).status).toBe(403)
    expect(fetched).toEqual([])
    expect(await (await write(send, owner, promo)).json()).toMatchObject({ sent: 1 })
    expect(fetched).toHaveLength(1)
    expect(await (await call('/api/sapabot/campaigns', { cookie: staff })).json()).toMatchObject({ sentLast24h: 1, recent: [{ campaign_key: 'promo', total_sent: 1 }] })
  })
})
