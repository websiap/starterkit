// Helpers for tests that check alerts: a stub of the Telegram Bot API and settings updates.
import { expect, vi } from 'vitest'
import { call } from '../../../tests/helpers'

export const TOKEN = '123456:AAHk9vYbZ3xQe7Lm2Np4Rt6Uw8Yz0Ab1Cd3'
export const CHAT = '-1001234567890'

export type Sent = { method: string; body: { chat_id?: string; text?: string } }

/** Replaces only api.telegram.org for this test; `answer` decides Telegram's reply. */
export function stubTelegram() {
  const sent: Sent[] = []
  const stub = { sent, answer: (): Response => Response.json({ ok: true, result: {} }) }
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== 'api.telegram.org') return real(input, init)
    sent.push({ method: url.pathname.split('/').pop()!, body: JSON.parse(String(init?.body ?? '{}')) })
    return stub.answer()
  })
  return stub
}

/** Saves alert settings through the starter's settings route, as an admin does. */
export async function saveAlerts(cookie: string, changes: Record<string, unknown>) {
  const response = await call('/api/admin/settings/alerts', { method: 'PUT', cookie, body: { changes } })
  expect(response.status).toBe(200)
}

export const alertsOn = (cookie: string, extra: Record<string, unknown> = {}) =>
  saveAlerts(cookie, { 'alerts.botToken': TOKEN, 'alerts.chatId': CHAT, 'alerts.enabled': true, ...extra })
