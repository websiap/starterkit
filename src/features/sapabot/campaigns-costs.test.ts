import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { sendCampaign } from './campaigns'

describe('sapabot Phase 7 campaigns, tracked links, costs, and agent toggles', () => {
  it('sends segmented campaign with anti-duplicate lock and tracks link clicks privately', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/settings/sapabot-channels', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.telegramBotToken': '123:XYZ' } },
    })

    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('telegram', '9001', 'Bayu')
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: 'Halo' })

    const sent: string[] = []
    const fakeFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(String(init?.body ?? ''))
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as typeof fetch

    const r1 = await sendCampaign(env, {
      segmentId: 'telegram_all',
      campaignKey: 'promo-desember',
      messageText: 'Diskon 20% akhir tahun!',
      fetchImpl: fakeFetch,
    })
    expect(r1.sent).toBe(1)
    expect(r1.skippedDuplicate).toBe(0)
    expect(sent).toHaveLength(1)

    // Re-running the same campaignKey skips duplicates
    const r2 = await sendCampaign(env, {
      segmentId: 'telegram_all',
      campaignKey: 'promo-desember',
      messageText: 'Diskon 20% akhir tahun!',
      fetchImpl: fakeFetch,
    })
    expect(r2.sent).toBe(0)
    expect(r2.skippedDuplicate).toBe(1)

    // Tracked link redirect
    const code = await db.sapabotCreateTrackedLink({
      conversationId: conv.id,
      target: 'promo',
      targetUrl: 'https://toko.example.com/promo',
    })
    const redir = await call(`/l/${code}`)
    expect(redir.status).toBe(302)
    expect(redir.headers.get('location')).toBe('https://toko.example.com/promo')
  })

  it('tracks model costs, updates monthly budget & custom prices, and toggles tools + global pause', async () => {
    const { cookie } = await bootstrapAdmin()
    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('gowa', '628999@s.whatsapp.net', 'Dewa')
    await db.sapabotAppendMessage({
      conversationId: conv.id,
      role: 'assistant',
      content: 'Halo!',
      modelUsed: 'gpt-4o-mini',
      inputTokens: 1000,
      outputTokens: 200,
      costUsd: 0.00027,
    })

    const budgetRes = await call('/api/admin/sapabot/costs/budget', {
      method: 'PUT',
      cookie,
      body: { usd: 25 },
    })
    expect(budgetRes.status).toBe(200)

    const priceRes = await call('/api/admin/sapabot/costs/prices', {
      method: 'PUT',
      cookie,
      body: { model_id: 'custom-llm', input_per_1m: 1.5, cached_per_1m: 0.2, output_per_1m: 4.5 },
    })
    expect(priceRes.status).toBe(200)

    const reportRes = await call('/api/admin/sapabot/costs?days=30', { cookie })
    expect(reportRes.status).toBe(200)
    const report = (await reportRes.json()) as {
      monthlyBudgetUsd: number
      byModel: Array<{ model_used: string; turns: number }>
      customPrices: Array<{ model_id: string }>
    }
    expect(report.monthlyBudgetUsd).toBe(25)
    expect(report.byModel.some(m => m.model_used === 'gpt-4o-mini' && m.turns === 1)).toBe(true)
    expect(report.customPrices.some(p => p.model_id === 'custom-llm')).toBe(true)

    // Tool toggle & global pause
    const toggleRes = await call('/api/sapabot/agent/tools/toggle', {
      method: 'POST',
      cookie,
      body: { tool: 'scheduleAppointment' },
    })
    expect(toggleRes.status).toBe(200)
    const tJson = (await toggleRes.json()) as { disabledTools: string[] }
    expect(tJson.disabledTools).toContain('scheduleAppointment')

    const pauseRes = await call('/api/sapabot/agent/pause', {
      method: 'POST',
      cookie,
      body: { paused: true },
    })
    expect(pauseRes.status).toBe(200)
    expect((await db.sapabotAgentBehavior()).botPaused).toBe(true)
  })
})
