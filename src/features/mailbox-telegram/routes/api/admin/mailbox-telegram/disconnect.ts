import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { saveTelegram } from '@/features/mailbox-telegram/http'

/** Stops forwarding and forgets the chat. The token stays, to connect another chat. */
export const POST: Handler<Env> = async (c) => (await saveTelegram(c, { 'telegram.enabled': false, 'telegram.chatId': null })) ?? c.json({ ok: true })
