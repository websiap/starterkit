import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAliasInput } from '@/features/mailbox/contract'
import { badRequest, caller, forbidden } from '@/features/mailbox/http'

/** The aliases and the mail domain: everyone reads them (the inbox filters by alias); only admins change them. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mailboxListAliases())

export const POST: Handler<Env> = async (c) => {
  const input = parseAliasInput(await jsonInput(c))
  if (!input) return badRequest(c, 'Nama alamat 1-64 karakter: huruf kecil, angka, titik, minus, atau garis bawah. Label maks. 60 dan catatan maks. 300 karakter.')
  const alias = await database(c.env).mailboxCreateAlias(caller(c), input)
  if (alias === 'forbidden') return forbidden(c)
  if (alias === 'no-domain') return c.json({ error: 'Domain surat belum diatur. Isi di pengaturan.' }, 409)
  if (alias === 'taken') return c.json({ error: 'Alamat itu sudah dipakai.' }, 409)
  return c.json(alias, 201)
}
