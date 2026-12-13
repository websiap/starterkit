import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { analyzePendingConversations, parseInsightJson } from './automation/insights'
import { applySuggestion, autoApplyCopilot, runFlywheel } from './automation/flywheel'
import { runFollowups } from './automation/followup'
import { checkBotHealth } from './automation/watchdog'

async function configureFakeAi(cookie: string) {
  await call('/api/admin/settings/sapabot-ai', {
    method: 'PUT',
    cookie,
    body: { changes: { 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test-auto' } },
  })
}

describe('sapabot Phase 6 automation (insights, flywheel, follow-up, watchdog, purge)', () => {
  it('parses insight JSON and grades idle conversations + extracts customer facts', async () => {
    expect(parseInsightJson('invalid')).toBeNull()
    const { cookie } = await bootstrapAdmin()
    await configureFakeAi(cookie)

    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('telegram', 'u-1', 'Tono')
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: 'Apakah ada cabang di Bandung?' })
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'assistant', content: 'Maaf saya belum punya info cabang Bandung.' })

    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  sentiment: 'neutral',
                  resolution: 'unresolved',
                  bot_score: 3,
                  topics: ['cabang', 'bandung'],
                  summary: 'Pelanggan menanyakan lokasi cabang Bandung.',
                  missed_kb: 'Apakah ada cabang di Bandung?',
                  sale_opportunity: true,
                  customer_facts: ['Berdomisili di Bandung'],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 40 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    // Simulate 4 hours later so the conversation is idle (> 3h)
    const fourHoursLater = Date.now() + 4 * 60 * 60 * 1000
    const res = await analyzePendingConversations(env, { now: fourHoursLater, fetchImpl: fakeFetch })
    expect(res.analyzed).toBe(1)

    const insights = await db.sapabotListInsights(10)
    expect(insights).toHaveLength(1)
    expect(insights[0]?.missed_kb).toBe('Apakah ada cabang di Bandung?')
    expect(insights[0]?.sale_opportunity).toBe(true)

    const facts = await db.sapabotCustomerFacts(conv.id)
    expect(facts).toEqual(['Berdomisili di Bandung'])
  })

  it('runs flywheel, applies KB/lesson suggestions, and respects Copilot placeholder safety', async () => {
    const { cookie } = await bootstrapAdmin()
    await configureFakeAi(cookie)
    const db = database(env)

    // Seed an insight with missed_kb and an owner takeover conversation
    const conv = await db.sapabotGetOrCreateConv('gowa', '628111@s.whatsapp.net', 'Sari')
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: 'Bisa COD?' })
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'owner', content: 'Bisa COD khusus area Jabodetabek ya kak.' })
    await db.sapabotUpsertInsight({
      conversationId: conv.id,
      analyzedAt: Date.now(),
      sentiment: 'positive',
      resolution: 'escalated',
      botScore: 3,
      topics: ['cod'],
      summary: 'Pelanggan tanya COD.',
      missedKb: 'Apakah melayani pembayaran COD?',
      saleOpportunity: false,
      customerFacts: [],
    })

    let callIdx = 0
    const fakeFetch = (async () => {
      callIdx++
      const text =
        callIdx === 1
          ? JSON.stringify({ title: 'Pembayaran COD', content: 'COD tersedia untuk Jabodetabek. [LENGKAPI DI SINI]' })
          : JSON.stringify({ lesson: 'Selalu informasikan bahwa COD hanya berlaku untuk wilayah Jabodetabek.' })
      return new Response(
        JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const fw = await runFlywheel(env, { fetchImpl: fakeFetch })
    expect(fw.created).toBe(2)

    // Turn on Copilot mode: lesson should auto-apply, KB draft with [LENGKAPI DI SINI] should stay proposed!
    await call('/api/sapabot/improvements/autonomy', {
      method: 'PUT',
      cookie,
      body: { level: 'copilot' },
    })
    const copilot = await autoApplyCopilot(env)
    expect(copilot.applied).toBe(1)

    const lessons = await db.sapabotGetLessons()
    expect(lessons).toHaveLength(1)
    expect(lessons[0]).toContain('Jabodetabek')

    const remaining = await db.sapabotListSuggestions('proposed')
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.kind).toBe('kb_entry')

    // Manual apply of remaining KB entry creates a KB doc
    expect(await applySuggestion(env, remaining[0]!.id)).toBe(true)
    const docs = await db.sapabotListKbDocs()
    expect(docs.some(d => d.title === 'Pembayaran COD' && d.source_type === 'flywheel')).toBe(true)
  })

  it('sends at most one follow-up per hot conversation within 3–20h window', async () => {
    const { cookie } = await bootstrapAdmin()
    await configureFakeAi(cookie)
    await call('/api/admin/settings/sapabot', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.followupEnabled': true } },
    })
    await call('/api/admin/settings/sapabot-channels', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.telegramBotToken': '123:ABC' } },
    })

    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('telegram', '555', 'Rudi')
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: 'Berapa harga paket pro?' })
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'assistant', content: 'Paket pro Rp250.000/bulan.' })
    await db.sapabotUpsertInsight({
      conversationId: conv.id,
      analyzedAt: Date.now(),
      sentiment: 'positive',
      resolution: 'abandoned',
      botScore: 5,
      topics: ['harga'],
      summary: 'Tanya harga paket pro.',
      missedKb: null,
      saleOpportunity: true,
      customerFacts: [],
    })

    const sentPayloads: string[] = []
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('api.telegram.org')) {
        sentPayloads.push(String(init?.body ?? ''))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Halo Kak Rudi, apakah masih ada pertanyaan tentang paket pro?' } }],
          usage: { prompt_tokens: 40, completion_tokens: 15 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const fiveHoursLater = Date.now() + 5 * 60 * 60 * 1000
    const r1 = await runFollowups(env, { now: fiveHoursLater, fetchImpl: fakeFetch })
    expect(r1.sent).toBe(1)
    expect(sentPayloads).toHaveLength(1)

    // Second run must never send a duplicate follow-up
    const r2 = await runFollowups(env, { now: fiveHoursLater + 60_000, fetchImpl: fakeFetch })
    expect(r2.sent).toBe(0)
  })

  it('triggers watchdog alert at >= 3 failures with 6h throttle and purges >90d messages', async () => {
    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('telegram', '888', 'Lina')
    for (let i = 0; i < 3; i++) {
      await db.sapabotAppendMessage({
        conversationId: conv.id,
        role: 'assistant',
        content: 'Maaf, terjadi gangguan sementara di sisi kami. Silakan coba lagi beberapa saat.',
      })
    }

    const w1 = await checkBotHealth(env)
    expect(w1).toEqual({ failures: 3, alerted: true })
    // Throttled on immediate re-check
    const w2 = await checkBotHealth(env)
    expect(w2).toEqual({ failures: 3, alerted: false })

    // Purge with 0ms maxAge removes all messages immediately
    const purged = await db.sapabotPurgeOldMessages(Date.now() + 1000, 0)
    expect(purged).toBe(3)
    expect(await db.sapabotLastMessages(conv.id)).toHaveLength(0)
  })
})
