import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { getNichePack } from './niches'

describe('sapabot inbox, leads, tickets, niche packs, and CSV export', () => {
  it('lists inbox conversations, supports pause/resume with optional context note, and filters', async () => {
    const { cookie } = await bootstrapAdmin()
    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('gowa', '628123000111@s.whatsapp.net', 'Dina')
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: 'Halo mau tanya harga' })

    const listRes = await call('/api/sapabot/inbox', { cookie })
    expect(listRes.status).toBe(200)
    const { items } = (await listRes.json()) as { items: Array<{ id: string; last_message: string; is_paused: boolean }> }
    expect(items).toHaveLength(1)
    expect(items[0]?.last_message).toBe('Halo mau tanya harga')
    expect(items[0]?.is_paused).toBe(false)

    // Pause conversation
    const pauseRes = await call(`/api/sapabot/inbox/${conv.id}/pause`, { method: 'POST', cookie, body: {} })
    expect(pauseRes.status).toBe(200)

    const pausedOnly = await call('/api/sapabot/inbox?f=paused', { cookie })
    expect(((await pausedOnly.json()) as { items: unknown[] }).items).toHaveLength(1)

    // Resume with optional context note
    const resumeRes = await call(`/api/sapabot/inbox/${conv.id}/resume`, {
      method: 'POST',
      cookie,
      body: { summary: 'Pelanggan sudah sepakat pesan 3 box.' },
    })
    expect(resumeRes.status).toBe(200)

    const threadRes = await call(`/api/sapabot/inbox/${conv.id}`, { cookie })
    const thread = (await threadRes.json()) as {
      conversation: { is_paused: boolean }
      messages: Array<{ role: string; content: string }>
    }
    expect(thread.conversation.is_paused).toBe(false)
    expect(thread.messages.some(m => m.role === 'owner' && m.content.includes('3 box'))).toBe(true)
  })

  it('manages leads, applies niche pack labels, and exports formula-safe CSV', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/sapabot/agent/settings', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.niche': 'kuliner' } },
    })

    const db = database(env)
    const leadId = await db.sapabotCreateLead({
      name: '=HYPERLINK("bad")',
      contact: '08123456789',
      intent: 'Reservasi 4 orang malam ini',
      notes: 'Meja dekat jendela',
    })

    const listRes = await call('/api/sapabot/leads', { cookie })
    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as { items: Array<{ id: string; status: string }>; niche: { id: string } }
    expect(listJson.niche.id).toBe('kuliner')
    expect(listJson.items).toHaveLength(1)

    const patchRes = await call(`/api/sapabot/leads/${leadId}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'contacted' },
    })
    expect(patchRes.status).toBe(200)

    const csvRes = await call('/api/sapabot/leads/export', { cookie })
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers.get('content-type')).toContain('text/csv')
    const csv = await csvRes.text()
    expect(csv).toContain("'=HYPERLINK")
    expect(csv).toContain('contacted')

    expect(getNichePack('klinik').recordPlural).toBe('Pasien & Booking')
    expect(getNichePack('unknown').id).toBe('umum')
  })

  it('lists and resolves escalation tickets while clearing conversation open_ticket_id', async () => {
    const { cookie } = await bootstrapAdmin()
    const db = database(env)
    const conv = await db.sapabotGetOrCreateConv('telegram', '777', 'Arif')
    const ticketId = await db.sapabotCreateTicket({
      conversationId: conv.id,
      category: 'complaint',
      summary: 'Pesanan telat',
    })

    const escalated = await call('/api/sapabot/inbox?f=escalated', { cookie })
    expect(((await escalated.json()) as { items: unknown[] }).items).toHaveLength(1)

    const resResolve = await call(`/api/sapabot/tickets/${ticketId}/resolve`, {
      method: 'POST',
      cookie,
      body: {},
    })
    expect(resResolve.status).toBe(200)

    const after = await call('/api/sapabot/inbox?f=escalated', { cookie })
    expect(((await after.json()) as { items: unknown[] }).items).toHaveLength(0)

    const resolvedList = await call('/api/sapabot/tickets?status=resolved', { cookie })
    const resolved = (await resolvedList.json()) as { items: Array<{ id: string; status: string; resolved_by_name: string | null }> }
    expect(resolved.items).toHaveLength(1)
    expect(resolved.items[0]?.status).toBe('resolved')
    expect(resolved.items[0]?.resolved_by_name).toBeTruthy()
  })
})
