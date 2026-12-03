import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { rateAllowed } from '@/features/feedback/rate'

it('counts per key in a fixed window', async () => {
  const results = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const { sql } = state.storage
    const allow = (key: string, now: number) => rateAllowed(sql, [{ key, limit: 2 }], 1000, now)
    return [allow('1:vote:a', 0), allow('1:vote:a', 10), allow('1:vote:a', 20), allow('2:vote:a', 20), allow('1:vote:a', 1000)]
  })
  expect(results).toEqual([true, true, false, true, true])
})

it('counts every key or none: a visitor at their limit does not use up the IP', async () => {
  const results = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const { sql } = state.storage
    const allow = (visitor: string) => rateAllowed(sql, [{ key: `1:post:v:${visitor}`, limit: 1 }, { key: '1:post:ip:x', limit: 3 }], 1000, 0)
    const calls = [allow('a'), allow('a'), allow('a'), allow('b'), allow('c'), allow('d')]
    return { calls, ip: sql.exec<{ count: number }>("SELECT count FROM fb_rate WHERE key = '1:post:ip:x'").one().count }
  })
  expect(results).toEqual({ calls: [true, false, false, true, true, false], ip: 3 })
})
