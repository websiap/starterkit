import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Guide } from '@/features/mizwala/guide/Guide'

/** GET /panduan: the administrator's guide, with addresses for the host it is served from. */
export const GET: Handler<Env> = (c) => c.render(<Guide origin={new URL(c.req.url).origin} />)
