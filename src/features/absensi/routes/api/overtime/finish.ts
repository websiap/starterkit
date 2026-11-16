import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { overtimePunch } from '@/features/overtime/http'

export const POST: Handler<Env> = (c) => overtimePunch(c, 'finish')
