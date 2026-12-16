// Offline reading (SPEC "Phase 5", PWA). The service worker (public/sw.js) keeps the /app shell and its assets; this
// file keeps the signed-in user and a copy of a few API answers in IndexedDB, so the app opens without a connection
// and shows the last opened boards and chats. Writes always need the connection: nothing is queued. One user's copy
// at a time: another account, an ended session, logging out, or the setting turned off deletes it.
import type { AuthUser } from '@/features/auth/contract'
import { queryClient, RequestError } from '@/ui/shared'
import type { Me } from '../contract'
import { ME } from './me'
import { refresh } from './write'
import { clearSends } from './sends'
import { clearCreates } from './Creates'
import { clearNavigation } from './navigation'
import { clearTaskEdits } from './tasks'
import { clearCheers } from './reactions'
import { reads } from './comm'
import { getPublicSettings } from '@/ui/site'
import { evicted, groupOf } from './offline-keys'

function resetLocal() {
  clearNavigation()
  clearSends()
  clearCreates()
  clearTaskEdits()
  clearCheers()
  reads.clear()
}

const DATABASE = 'ruangtim-offline'
const CACHE_PREFIX = 'ruangtim-shell-'
const ENTRIES = 'entries'
const META = 'meta'

type Entry = { key: string; userId: number; group: string; data: unknown; at: number }

export const offlineEnabled = () => getPublicSettings()['ruangtim.offline'] !== false

let opened: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      const entries = request.result.createObjectStore(ENTRIES, { keyPath: 'key' })
      entries.createIndex('group', 'group')
      request.result.createObjectStore(META)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { opened = null; reject(request.error) }
  })
  return opened
}

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function run<T>(mode: IDBTransactionMode, work: (entries: IDBObjectStore, meta: IDBObjectStore) => Promise<T>): Promise<T> {
  const transaction = (await open()).transaction([ENTRIES, META], mode)
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  const result = await work(transaction.objectStore(ENTRIES), transaction.objectStore(META))
  await finished
  return result
}

const storedUser = () => run('readonly', async (_, meta) => (await done(meta.get('user'))) as AuthUser | undefined)

/** Deletes the offline copy and the cached shell (logout, another account, the setting turned off). */
async function forgetOffline(): Promise<void> {
  persistFor = null
  if ('indexedDB' in globalThis) {
    await run('readwrite', async (entries, meta) => { entries.clear(); meta.clear() }).catch(() => {})
  }
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (registration?.active) await message(registration.active, { type: 'RUANGTIM_CLEAR_SHELL' }).catch(() => {})
  }
  if ('caches' in globalThis) {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX)).map(key => caches.delete(key)))
  }
}

let sessionId: number | null = null
let previous: Me | undefined

export async function endSession() {
  sessionId = null
  previous = undefined
  refresh.clear()
  resetLocal()
  queryClient.clear()
  await forgetOffline()
}

// --- Keeping answers -----------------------------------------------------------------------------------------------

let persistFor: number | null = null

async function save(userId: number, key: string, data: unknown, at: number) {
  const rule = groupOf(key)
  if (!rule) return
  await run('readwrite', async (entries, meta) => {
    if (persistFor !== userId || (await done(meta.get('user')) as AuthUser | undefined)?.id !== userId) return
    entries.put({ key, userId, group: rule.group, data, at } satisfies Entry)
    const same = (await done(entries.index('group').getAll(rule.group))) as Entry[]
    for (const old of evicted(same, key, rule.max)) entries.delete(old)
  })
}

// --- A connection that fails ----------------------------------------------------------------------------------------

// Answers served from the cache after a network failure: not copied again, and they mark the connection as down.
const stale = new WeakSet<object>()
let down = false
const downListeners = new Set<() => void>()
function setDown(value: boolean) {
  if (down === value) return
  down = value
  for (const listener of downListeners) listener()
}
export const subscribeDown = (listener: () => void) => { downListeners.add(listener); return () => { downListeners.delete(listener) } }
/** True after a request failed for the network and until one succeeds (the browser may still say it is online). */
export const isDown = () => down

/**
 * A refetch that fails for the network keeps what the page already shows (the offline copy or the last answer)
 * instead of turning into an error page: the default query function answers the cached data then. Other errors (a
 * 403, a 404) still fail. Writes are not affected: they fail with `translateNetworkErrors`'s message.
 */
export function keepDataWhenOffline(): void {
  const defaults = queryClient.getDefaultOptions()
  const fetchQuery = defaults.queries?.queryFn
  if (typeof fetchQuery !== 'function') return
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, queryFn: async (context) => {
    try {
      const data = await fetchQuery(context)
      setDown(false)
      return data
    } catch (error) {
      if (!(error instanceof TypeError)) throw error
      setDown(true)
      const cached = queryClient.getQueryData(context.queryKey)
      if (cached === undefined) throw error
      if (typeof cached === 'object' && cached !== null) stale.add(cached)
      return cached
    }
  } } })
}

// A denied item can also appear in a board, search result or home feed. Drop old snapshots and outstanding
// reads together, then let visible queries rebuild from the API. Never reset the failed query into a retry loop.
function discardPreviews(except: string) {
  resetLocal()
  const owner = persistFor
  if (owner !== null) void run('readwrite', async (entries, meta) => {
    if ((await done(meta.get('user')) as AuthUser | undefined)?.id !== owner) return
    entries.clear()
    const me = queryClient.getQueryData<Me>([ME])
    if (me && me.id === owner) entries.put({ key: ME, userId: owner, group: ME, data: me, at: Date.now() } satisfies Entry)
  }).catch(() => {})
  const predicate = ({ queryKey: [key] }: { queryKey: readonly unknown[] }) =>
    typeof key === 'string' && key.startsWith('/api/ruangtim/') && key !== except && key !== ME
  queryClient.removeQueries({ predicate, type: 'inactive' })
  void queryClient.resetQueries({ predicate, type: 'active' })
}

const unvisited = new WeakSet<object>()
queryClient.getQueryCache().subscribe(event => {
  if (event.type === 'observerAdded' && unvisited.delete(event.query)) {
    const key = event.query.queryKey[0]
    if (persistFor !== null && typeof key === 'string' && groupOf(key) && event.query.state.data !== undefined) {
      void save(persistFor, key, event.query.state.data, event.query.state.dataUpdatedAt).catch(() => {})
    }
  }
  if (event.type !== 'updated') return
  const { query, action } = event
  const key = query.queryKey[0]
  if (typeof key !== 'string' || !key.startsWith('/api/ruangtim/')) return
  if (action.type === 'error' && action.error instanceof RequestError) {
    const { status } = action.error
    if (status === 401 || (key === ME && status === 403)) {
      void endSession().finally(() => location.replace('/login'))
    } else if ((status === 403 || status === 404) && query.state.data !== undefined) {
      query.setState({ data: undefined, dataUpdatedAt: 0 })
      discardPreviews(key)
    }
    return
  }
  if (action.type !== 'success' || action.manual) return
  if (query.meta?.navigationPreview && !query.getObserversCount()) { unvisited.add(query); return }
  unvisited.delete(query)
  const data = query.state.data
  if (typeof data === 'object' && data !== null && stale.has(data)) return
  if (key === ME) {
    const me = data as Me
    if (sessionId !== null && me.id !== sessionId) {
      void endSession().finally(() => location.reload())
      return
    }
    if (previous && (previous.rooms !== me.rooms || previous.role !== me.role)) {
      const visible = new Set(me.rooms.map(room => room.id))
      if (previous.role !== me.role || previous.rooms.some(room => !visible.has(room.id))) discardPreviews(key)
    }
    previous = me
  }
  if (persistFor !== null && groupOf(key)) void save(persistFor, key, data, query.state.dataUpdatedAt).catch(() => {})
})

// --- Hooks (client.ts) ---------------------------------------------------------------------------------------------

/** After `/api/auth/me` answered: keep this user's copy, or delete it when the session ended or the user changed. */
export async function rememberSession(user: AuthUser | null): Promise<void> {
  const next = user && !user.must_change_password ? user.id : null
  if (sessionId !== null && sessionId !== next) {
    await endSession()
    if (next !== null) { location.reload(); throw new Error('Akun berganti. Muat ulang halaman.') }
  }
  sessionId = next
  if (!('indexedDB' in globalThis) || (persistFor !== null && persistFor === next && offlineEnabled())) return
  await storeSession(user).catch((error: unknown) => console.warn('Salinan offline gagal disimpan.', error))
}

async function storeSession(user: AuthUser | null) {
  if (!user || user.must_change_password || !offlineEnabled()) {
    if (!offlineEnabled() || await storedUser().catch(() => undefined)) await forgetOffline()
    return
  }
  const before = await storedUser().catch(() => undefined)
  if (before && before.id !== user.id) await forgetOffline()
  await run('readwrite', async (_, meta) => { meta.put(user, 'user') })
  if (sessionId === user.id) persistFor = user.id
}

/** No connection at start: the stored user, with the kept answers put back into the query cache. */
export async function offlineSession(): Promise<AuthUser | null> {
  if (!('indexedDB' in globalThis) || !offlineEnabled()) return null
  const user = await storedUser().catch(() => undefined)
  if (!user) return null
  if (sessionId !== null && sessionId !== user.id) return null
  sessionId = user.id
  if (persistFor === user.id) return user
  const entries = await run('readonly', async (store) => (await done(store.getAll())) as Entry[])
  for (const entry of entries) {
    if (entry.userId !== user.id) continue
    if (entry.key === ME) previous = entry.data as Me
    queryClient.setQueryData([entry.key], entry.data, { updatedAt: entry.at })
  }
  persistFor = user.id // the connection may come back: later fetches refresh the copy
  return user
}

// --- Service worker ------------------------------------------------------------------------------------------------

async function message(worker: ServiceWorker, body: object): Promise<void> {
  const channel = new MessageChannel()
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const timer = setTimeout(() => reject(new Error('timeout')), 20_000)
  channel.port1.onmessage = event => event.data?.ok ? resolve() : reject(new Error('refused'))
  worker.postMessage(body, [channel.port2])
  try { await promise } finally { clearTimeout(timer); channel.port1.close() }
}

/** Registers the worker (production builds only: never cache Vite's development modules) and stores the shell. */
export async function startOffline(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  if (!offlineEnabled()) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    await forgetOffline()
    await registration?.unregister()
    return
  }
  if (!import.meta.env.PROD) return
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  const ready = await navigator.serviceWorker.ready
  const worker = ready.active ?? registration.active
  if (!worker) return
  const assets = new Set<string>([
    ...performance.getEntriesByType('resource').map(entry => entry.name),
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]')).map(script => script.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"],link[rel="modulepreload"]')).map(link => link.href),
  ])
  await message(worker, { type: 'RUANGTIM_WARM_SHELL', assets: [...assets] })
}

/**
 * A failed connection shows as "Failed to fetch" in every error toast: API calls get an Indonesian message instead.
 * Still a TypeError, which is how the starter's session check recognises a network failure.
 */
export function translateNetworkErrors(): void {
  const original = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    try { return await original(input, init) }
    catch (error) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      const api = url.startsWith('/api/') || url.startsWith(`${location.origin}/api/`)
      if (!api || !(error instanceof TypeError)) throw error
      throw new TypeError(navigator.onLine
        ? 'Server tidak bisa dihubungi. Periksa koneksi lalu coba lagi.'
        : 'Kamu sedang offline. Sambungkan internet lalu coba lagi.')
    }
  }
}
