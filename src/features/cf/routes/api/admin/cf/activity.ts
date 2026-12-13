import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isCfId, type ActivityKind } from '@/features/cf/contract'
import { database } from '@/server/db'

const KINDS: ActivityKind[] = ['token', 'dns', 'tunnel']

/** `?kind=&account=&q=&before=<id>`: newest first, 50 a page; `next` is the `before` of the next page. */
export const GET: Handler<Env> = async (c) => {
  const kind = c.req.query('kind'), account = c.req.query('account'), q = c.req.query('q')?.trim(), before = c.req.query('before')
  if (kind && !KINDS.includes(kind as ActivityKind)) return c.json({ error: 'Jenis tidak valid.' }, 400)
  if (account && !isCfId(account)) return c.json({ error: 'Akun tidak valid.' }, 400)
  if (q && q.length > 200) return c.json({ error: 'Kata kunci terlalu panjang.' }, 400)
  if (before && !/^[1-9]\d{0,15}$/.test(before)) return c.json({ error: 'Halaman tidak valid.' }, 400)
  return c.json(await database(c.env).cfListActivity({ kind: (kind || undefined) as ActivityKind | undefined, account: account || undefined, q: q || undefined, before: before ? Number(before) : undefined }))
}
