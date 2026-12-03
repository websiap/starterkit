import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { listPage } from '@/features/feedback/portal/list-page'

/** A product's portal: every public board, sorted and searchable. */
export const GET: Handler<Env> = (c) => listPage(c, null)
