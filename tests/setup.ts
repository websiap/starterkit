import { abortAllDurableObjects, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach } from 'vitest'

// Each test starts with an empty database. `reset()` from cloudflare:test does not clear
// Durable Object SQLite, so wipe the `main` object and restart instances to rerun migrations.
afterEach(async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.deleteAll())
  // R2 is not part of Durable Object storage: empty the bucket too.
  const { objects } = await env.FILES.list()
  if (objects.length) await env.FILES.delete(objects.map((object) => object.key))
  await abortAllDurableObjects()
})
