import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { fetchWebPageForKb } from '@/features/sapabot/kb/crawl'
import { syncIfEnabled } from '@/features/sapabot/kb/semantic'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { url?: unknown } | null
  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  if (!url) return c.json({ error: 'URL halaman wajib diisi.' }, 400)

  try {
    const page = await fetchWebPageForKb(url)
    const doc = await database(c.env).sapabotSaveKbDoc({
      title: page.title,
      content: page.content,
      sourceType: 'web',
      sourceUrl: page.sourceUrl,
    })
    c.executionCtx.waitUntil(syncIfEnabled(c.env))
    return c.json({ doc }, 201)
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : 'Gagal mengimpor halaman web.' },
      400,
    )
  }
}
