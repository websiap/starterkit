import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// A private tool: search engines are asked to stay out (every page also says noindex).
export const GET: Handler<Env> = (c) => c.text('User-agent: *\nDisallow: /\n')
