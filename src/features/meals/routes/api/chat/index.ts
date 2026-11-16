import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalid, noContent, route } from '@/features/meals/http'
import { BUSY_MESSAGE } from '@/features/meals/chat'

const chatFor = (c: Parameters<Handler<Env>>[0]) => c.env.CHAT.getByName(`user-${c.get('user').id}`)

export const GET: Handler<Env> = route(async (c) => c.json(await chatFor(c).session()))

export const POST: Handler<Env> = route(async (c) => {
  const body = await jsonInput(c)
  const { text, fileIds, timeZone } = body ?? {}
  if (typeof text !== 'string' || text.length > 20_000 || typeof timeZone !== 'string') return invalid(c)
  if (!Array.isArray(fileIds) || fileIds.length > 10 || !fileIds.every((id) => typeof id === 'string')) return invalid(c)
  if (!text.trim() && fileIds.length === 0) return c.json({ error: 'Pesan kosong.' }, 400)
  try { new Intl.DateTimeFormat('en-US', { timeZone }) } catch { return invalid(c) }

  try {
    const stream = await chatFor(c).send(c.get('user').id, { text, fileIds, timeZone })
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } })
  } catch (error) {
    if (error instanceof Error && error.message === BUSY_MESSAGE) return c.json({ error: error.message }, 409)
    throw error
  }
})

/** Starts a new conversation. Recipes, plans, lists, pantry and files are not touched. */
export const DELETE: Handler<Env> = route(async (c) => {
  try {
    await chatFor(c).reset()
    return noContent(c)
  } catch (error) {
    if (error instanceof Error && error.message === BUSY_MESSAGE) return c.json({ error: error.message }, 409)
    throw error
  }
})
