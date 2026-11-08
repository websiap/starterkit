import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { punch } from '@/features/attendance/http'

export const POST: Handler<Env> = (c) => punch(c, 'check-out')
