import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// The list of apps is part of Beranda.
export const GET: Handler<Env> = c => c.redirect('/#aplikasi')
