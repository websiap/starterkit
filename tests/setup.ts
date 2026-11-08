import { abortAllDurableObjects, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach } from 'vitest'

// Each test starts with an empty database. `reset()` from cloudflare:test does not clear
// Durable Object SQLite, so wipe the `main` object and restart instances to rerun migrations.
// Chat objects (named user-<id>) and uploaded files are wiped too.
afterEach(async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.deleteAll())
  for (const name of ['user-1', 'user-2', 'user-test']) await runInDurableObject(env.CHAT.getByName(name), (_, state) => state.storage.deleteAll())
  const { objects } = await env.FILES.list()
  if (objects.length) await env.FILES.delete(objects.map((object) => object.key))
  await abortAllDurableObjects()
})
