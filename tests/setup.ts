import { abortAllDurableObjects, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach } from 'vitest'

// Each test starts with an empty database. `reset()` from cloudflare:test does not clear
// Durable Object SQLite, so wipe the `main` object and restart instances to rerun migrations.
afterEach(async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.deleteAll())
  await abortAllDurableObjects()
})
