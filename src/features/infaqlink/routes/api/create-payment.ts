import { clientKey } from '@/features/auth/http'
import { database, input, route } from '@/features/infaqlink/http'

export const POST = route(async c => {
  const b = await input(c)
  const amount = typeof b.amount === 'number' ? b.amount : Number(b.amount)
  if (!Number.isFinite(amount)) return c.json({ success: false, error: 'Invalid amount' }, 400)
  const cf = c.req.raw.cf ?? {}
  const str = (v: unknown) => typeof v === 'string' ? v : null
  const ip = c.req.header('CF-Connecting-IP')
  const ipMasked = ip?.includes('.') ? ip.replace(/\.\d+\.\d+$/, '.xxx.xxx') : ip?.includes(':') ? ip.split(':').slice(0, 4).join(':') + ':xxxx:xxxx' : null
  const { status, body } = await database(c.env).infaqlinkCreatePayment({
    amount, link: typeof b.link === 'string' ? b.link.slice(0, 2000) : '',
    linkId: typeof b.linkId === 'string' ? b.linkId.slice(0, 100) : null,
    flow: b.flow === 'pop' ? 'pop' : b.flow === 'voucher' ? 'voucher' : 'qris',
    ...(typeof b.voucherCode === 'string' ? { voucherCode: b.voucherCode.slice(0, 100) } : {}),
    clientKey: clientKey(c), origin: new URL(c.req.url).origin, ipMasked, country: str(cf.country), city: str(cf.city), region: str(cf.region),
  })
  return c.json(body, status as 200 | 400 | 410 | 429 | 502 | 503)
})

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
