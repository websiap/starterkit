import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { rateAllowed } from '@/features/feedback/rate'

it('counts per key in a fixed window', async () => {
  const results = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const { sql } = state.storage
    const allow = (key: string, now: number) => rateAllowed(sql, key, 2, 1000, now)
    return [allow('1:vote:a', 0), allow('1:vote:a', 10), allow('1:vote:a', 20), allow('2:vote:a', 20), allow('1:vote:a', 1000)]
  })
  expect(results).toEqual([true, true, false, true, true])
})
