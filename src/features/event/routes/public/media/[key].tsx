import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { serveImage } from '@/features/event/media'

/** Event and organizer images from R2, cached for a year (a key never changes content). */
export const GET: Handler<Env> = async (c) => (await serveImage(c, c.req.param('key') ?? '')) ?? c.text('Gambar tidak ditemukan.', 404)
