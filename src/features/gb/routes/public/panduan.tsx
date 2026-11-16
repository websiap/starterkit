import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Guide } from '@/features/gb/guide/public/Guide'

/** GET /panduan: the integration guide, with examples for the host it is served from. */
export const GET: Handler<Env> = (c) => c.render(<Guide origin={new URL(c.req.url).origin} />)
