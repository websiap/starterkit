import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAccount, parseAliasInput } from '@/features/mailbox/contract'
import { badRequest, caller } from '@/features/mailbox/http'

export const GET: Handler<Env> = async (c) => {
  const account = parseAccount(new URL(c.req.url).searchParams)
  return account === null ? badRequest(c, 'Akun tidak valid.') : c.json(await database(c.env).mailboxListAliases(caller(c), account))
}

export const POST: Handler<Env> = async (c) => {
  const input = parseAliasInput(await jsonInput(c))
  if (!input) return badRequest(c, 'Nama alamat 1-64 karakter: huruf kecil, angka, titik, minus, atau garis bawah. Label maks. 60 dan catatan maks. 300 karakter.')
  const alias = await database(c.env).mailboxCreateAlias(caller(c), input)
  if (alias === 'no-domain') return c.json({ error: 'Domain surat belum diatur. Minta admin mengisinya di pengaturan.' }, 409)
  if (alias === 'no-account') return c.json({ error: 'Akun tidak ditemukan.' }, 404)
  if (alias === 'taken') return c.json({ error: 'Alamat itu sudah dipakai.' }, 409)
  return c.json(alias, 201)
}
