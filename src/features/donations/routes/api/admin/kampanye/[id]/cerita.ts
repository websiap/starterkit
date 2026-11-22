import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { storyInput } from '@/features/donations/contract'

// The campaign's story. PUT replaces it (sanitized by the Durable Object); POST returns what the same text would
// become, for the editor's preview, without saving.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const html = storyInput((await jsonInput(c))?.html)
  if (!Number.isSafeInteger(id) || id <= 0 || html === null) return c.json({ error: 'Input tidak valid.' }, 400)
  const story = await database(c.env).donationsSaveStory(c.get('user').id, id, html)
  if ('error' in story) return c.json({ error: story.error }, story.status)
  return c.json(story)
}

export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const html = storyInput((await jsonInput(c))?.html)
  if (!Number.isSafeInteger(id) || id <= 0 || html === null) return c.json({ error: 'Input tidak valid.' }, 400)
  const preview = await database(c.env).donationsPreviewRichText(c.get('user').id, html)
  if ('error' in preview) return c.json({ error: preview.error }, preview.status)
  return c.json(preview)
}
