import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { test as workerTest } from 'vitest'
import type { Sql } from '@/features/infaqlink/sql'

/** Run source domain regressions on the actual migrated Durable Object SQLite engine. */
export function sqlTest(name: string, body: (sql: Sql) => unknown | Promise<unknown>) {
  workerTest(name, async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => body(state.storage.sql as unknown as Sql))
  })
}
