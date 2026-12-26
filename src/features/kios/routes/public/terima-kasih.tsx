import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderThanks } from '@/features/kios/site/render'

/** Where a paid order is counted (SPEC 20): the order page itself never runs a tag. The same for everybody. */
export const GET: Handler<Env> = (c) => renderThanks(c)
