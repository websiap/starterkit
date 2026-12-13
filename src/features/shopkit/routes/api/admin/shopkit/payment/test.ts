import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Uji Koneksi: asks Duitku for the project's payment methods with the stored code and key. Creates nothing. */
export const POST: Handler<Env> = async (c) => c.json(await database(c.env).shopkitTestDuitku())
