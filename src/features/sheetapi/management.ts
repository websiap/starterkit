import type { Context, Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseId } from './contract'
import { GoogleApiError, GoogleClient } from './google-auth'

export function accountGoogle(handler: (c: Context<Env>, google: GoogleClient) => Promise<Response>): Handler<Env> {
  return async c => {
    const id = parseId(c.req.param('id'))
    if (!id) return c.json({ error: 'ID akun Google tidak valid.' }, 400)
    const account = await database(c.env).sheetapiAccountAccess(id)
    if (!account) return c.json({ error: 'Akun Google tidak ditemukan.' }, 404)
    try {
      return await handler(c, new GoogleClient(account))
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 404) return c.json({ error: 'Spreadsheet tidak ditemukan atau belum dibagikan ke akun ini.' }, 404)
      if (error instanceof GoogleApiError && error.status === 403) return c.json({ error: 'Akun Google tidak memiliki izin mengakses spreadsheet ini.' }, 403)
      if (error instanceof GoogleApiError) return c.json({ error: 'Google tidak dapat memproses permintaan. Periksa kredensial dan izin akun.' }, 502)
      throw error
    }
  }
}
