import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'

// GET /api/installer/account: what "Hapus akun saya" removes and leaves for the signed-in account (OwnAccount).
export const GET: Handler<Env> = async c => {
  const account = await database(c.env).installerOwnAccount(sessionToken(c))
  return account ? c.json(account) : c.json({ error: 'Silakan login.' }, 401)
}
