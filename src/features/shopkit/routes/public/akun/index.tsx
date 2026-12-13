import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { Island, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Akun Saya: orders, profile and saved addresses, password. Without a customer session it sends to Masuk. */
export const GET: Handler<Env> = async (c) => {
  const account = await database(c.env).shopkitAccount(await customerHash(c))
  if (!account) return c.redirect('/akun/masuk')
  return storePage(c, { title: 'Akun Saya', path: '/akun', noindex: true }, <div class="space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">Halo, {account.firstName}</h1>
      <p class="text-sm text-muted-foreground">{account.email}</p>
    </div>
    <Island page="account"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { account } })
}
