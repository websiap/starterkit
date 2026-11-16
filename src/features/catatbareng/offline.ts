import type { AuthUser } from '@/features/auth/contract'

export type OfflineFailure = {
  kind: 'item' | 'network' | 'session'
  message: string
  status: number | null
  code: string | null
}

export type PendingCreate<C = unknown> = {
  operationId: string
  accountId: number
  input: C
  createdAt: number
  updatedAt: number
  error: OfflineFailure | null
  /** Unknown delivery must replay the original payload, never edit an acknowledged operation. */
  mayHaveReachedServer: boolean
}

export type OfflineState<S = unknown, C = unknown> = {
  user: AuthUser
  snapshot: S | null
  savedAt: number | null
  pending: PendingCreate<C>[]
  sessionExpired: boolean
}

export type ReplayResult = {
  succeeded: string[]
  failed: string[]
  blocked: 'session' | 'network' | 'account' | null
}

type Account = Omit<OfflineState, 'pending'> & { accountId: number }
type Meta = { key: string; value: unknown }
type LogoutLease = { token: string; until: number }
type Stores = { accounts: IDBObjectStore; pending: IDBObjectStore; meta: IDBObjectStore }

export type OfflineStore = {
  retainOfflineIdentity(user: AuthUser): Promise<void>
  readOfflineState<S = unknown, C = unknown>(accountId?: number): Promise<OfflineState<S, C> | null>
  saveOfflineSnapshot<S>(accountId: number, snapshot: S): Promise<void>
  enqueueOfflineCreate<C extends object>(accountId: number, input: C): Promise<PendingCreate<C>>
  updateOfflineCreate<C extends object>(accountId: number, operationId: string, input: C): Promise<void>
  removeOfflineCreate(accountId: number, operationId: string): Promise<void>
  replayOfflineCreates<C extends object>(user: AuthUser, submit: (body: C & { operationId: string; accountId: number }) => Promise<unknown>): Promise<ReplayResult>
  markOfflineSessionExpired(accountId: number): Promise<void>
  getOfflineLogoutState(accountId: number): Promise<{ pendingCount: number }>
  logoutWithOfflineGuard(accountId: number, confirmDiscard: (pendingCount: number) => boolean | Promise<boolean>, logout: () => Promise<void>): Promise<boolean>
  subscribeOfflineChanges(listener: () => void): () => void
  close(): Promise<void>
}

const DEFAULT_DATABASE = 'catatbareng-offline-v1'
const requestValue = <T>(request: IDBRequest<T>) => {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error ?? new Error('Penyimpanan lokal gagal.'))
  return promise
}

// Reject lossy JSON coercions (undefined, dates, nonfinite numbers, cycles), not just IDB clone failures.
function assertJson(value: unknown, parents = new Set<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number' && Number.isFinite(value)) return
  if (typeof value !== 'object' || parents.has(value)) throw new Error('Data offline harus berupa JSON yang valid.')
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new Error('Data offline harus berupa JSON yang valid.')
  parents.add(value)
  if (Array.isArray(value)) {
    for (const item of value) assertJson(item, parents)
  } else {
    for (const item of Object.values(value)) assertJson(item, parents)
  }
  parents.delete(value)
}

function validateInput(input: object): void {
  assertJson(input)
  if (Array.isArray(input) || input === null || 'accountId' in input || 'operationId' in input) throw new Error('Identitas operasi tidak boleh ada di dalam data pengeluaran.')
}

function failureOf(error: unknown): OfflineFailure {
  const candidate = error && typeof error === 'object' ? error as { status?: unknown; message?: unknown; data?: { code?: unknown; error?: unknown } } : null
  const status = typeof candidate?.status === 'number' ? candidate.status : null
  const code = typeof candidate?.data?.code === 'string' ? candidate.data.code : null
  const kind = status === 401 || status === 403 ? 'session' : status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429 ? 'item' : 'network'
  const message = typeof candidate?.data?.error === 'string' ? candidate.data.error : typeof candidate?.message === 'string' ? candidate.message : kind === 'session' ? 'Masuk lagi dengan akun yang sama untuk mengirim antrean.' : kind === 'network' ? 'Belum dapat menghubungi server. Data tetap tersimpan; coba sinkronkan lagi.' : 'Pengeluaran ditolak server. Periksa data sebelum mencoba lagi.'
  return { kind, message, status, code }
}

/** Native IDB only: unavailable/quota errors propagate; an in-memory fallback would lose expenses. */
export function createOfflineStore(databaseName: string): OfflineStore {
  let database: Promise<IDBDatabase> | null = null
  let closed = false
  let replaying: Promise<ReplayResult> | null = null
  let replayAccount: number | null = null
  const listeners = new Set<() => void>()
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(databaseName)
  const emit = () => {
    for (const listener of listeners) queueMicrotask(listener)
  }
  if (channel) channel.onmessage = emit
  const changed = () => {
    emit()
    channel?.postMessage('changed')
  }
  const open = () => {
    if (closed) throw new Error('Penyimpanan offline sudah ditutup.')
    if (!database) {
      const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>()
      database = promise
      const request = indexedDB.open(databaseName, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('accounts', { keyPath: 'accountId' })
        db.createObjectStore('meta', { keyPath: 'key' })
        db.createObjectStore('pending', { keyPath: 'operationId' }).createIndex('accountId', 'accountId')
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => db.close()
        resolve(db)
      }
      request.onerror = () => { database = null; reject(request.error ?? new Error('Penyimpanan offline tidak tersedia.')) }
      request.onblocked = () => { database = null; reject(new Error('Tutup tab Catat Bareng lain untuk memperbarui penyimpanan offline.')) }
    }
    return database
  }
  async function transaction<T>(mode: IDBTransactionMode, action: (stores: Stores) => Promise<T>): Promise<T> {
    const db = await open()
    const tx = db.transaction(['accounts', 'pending', 'meta'], mode)
    const { promise: completed, resolve, reject } = Promise.withResolvers<void>()
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Perubahan lokal dibatalkan.'))
    tx.onerror = () => reject(tx.error ?? new Error('Penyimpanan lokal gagal.'))
    try {
      const result = await action({ accounts: tx.objectStore('accounts'), pending: tx.objectStore('pending'), meta: tx.objectStore('meta') })
      await completed
      return result
    } catch (error) {
      try { tx.abort() } catch { /* The failed transaction may already be inactive. */ }
      await completed.catch(() => undefined)
      throw error
    }
  }
  const metaValue = async <T>(stores: Stores, key: string) => (await requestValue(stores.meta.get(key)) as Meta | undefined)?.value as T | undefined
  const assertUnlocked = async (stores: Stores) => {
    const lease = await metaValue<LogoutLease>(stores, 'logout')
    if (lease && lease.until > Date.now()) throw new Error('Proses keluar sedang berlangsung di tab lain.')
  }
  const activeAccount = async (stores: Stores, accountId?: number): Promise<Account | null> => {
    const active = await metaValue<number>(stores, 'active')
    if (active === undefined || (accountId !== undefined && active !== accountId)) return null
    return await requestValue(stores.accounts.get(active)) as Account | undefined ?? null
  }
  const requireAccount = async (stores: Stores, accountId: number) => {
    await assertUnlocked(stores)
    const account = await activeAccount(stores, accountId)
    if (!account) throw new Error('Akun lokal berbeda. Masuk lagi dengan akun pemilik antrean.')
    return account
  }

  const store: OfflineStore = {
    async retainOfflineIdentity(user) {
      if (!Number.isSafeInteger(user.id) || user.id <= 0 || !user.active || user.must_change_password) throw new Error('Akun ini tidak dapat membuka data offline.')
      await transaction('readwrite', async stores => {
        await assertUnlocked(stores)
        const previous = await requestValue(stores.accounts.get(user.id)) as Account | undefined
        await requestValue(stores.accounts.put({ accountId: user.id, user, snapshot: previous?.snapshot ?? null, savedAt: previous?.savedAt ?? null, sessionExpired: false } satisfies Account))
        await requestValue(stores.meta.put({ key: 'active', value: user.id }))
      })
      changed()
    },
    async readOfflineState<S, C>(accountId?: number) {
      return transaction('readonly', async stores => {
        const account = await activeAccount(stores, accountId)
        if (!account) return null
        const pending = await requestValue(stores.pending.index('accountId').getAll(account.accountId)) as PendingCreate<C>[]
        pending.sort((a, b) => a.createdAt - b.createdAt || a.operationId.localeCompare(b.operationId))
        return { user: account.user, snapshot: account.snapshot as S | null, savedAt: account.savedAt, sessionExpired: account.sessionExpired, pending }
      })
    },
    async saveOfflineSnapshot(accountId, snapshot) {
      assertJson(snapshot)
      await transaction('readwrite', async stores => {
        const account = await requireAccount(stores, accountId)
        await requestValue(stores.accounts.put({ ...account, snapshot, savedAt: Date.now() }))
      })
      changed()
    },
    async enqueueOfflineCreate<C extends object>(accountId: number, input: C) {
      validateInput(input)
      const now = Date.now()
      const item: PendingCreate<C> = { operationId: crypto.randomUUID(), accountId, input, createdAt: now, updatedAt: now, error: null, mayHaveReachedServer: false }
      await transaction('readwrite', async stores => {
        const account = await requireAccount(stores, accountId)
        if (account.sessionExpired) throw new Error('Masuk lagi dengan akun yang sama sebelum menambah pengeluaran.')
        await requestValue(stores.pending.add(item))
      })
      changed()
      return item
    },
    async updateOfflineCreate(accountId, operationId, input) {
      validateInput(input)
      await transaction('readwrite', async stores => {
        await requireAccount(stores, accountId)
        const pending = await requestValue(stores.pending.get(operationId)) as PendingCreate | undefined
        if (!pending || pending.accountId !== accountId) throw new Error('Antrean tidak ditemukan untuk akun ini.')
        if (pending.mayHaveReachedServer) throw new Error('Status pengiriman belum pasti. Sinkronkan ulang sebelum mengubah data ini.')
        await requestValue(stores.pending.put({ ...pending, input, updatedAt: Date.now(), error: null }))
      })
      changed()
    },
    async removeOfflineCreate(accountId, operationId) {
      await transaction('readwrite', async stores => {
        await requireAccount(stores, accountId)
        const pending = await requestValue(stores.pending.get(operationId)) as PendingCreate | undefined
        if (!pending || pending.accountId !== accountId) throw new Error('Antrean tidak ditemukan untuk akun ini.')
        if (pending.mayHaveReachedServer) throw new Error('Status pengiriman belum pasti. Sinkronkan ulang sebelum menghapus data ini.')
        await requestValue(stores.pending.delete(operationId))
      })
      changed()
    },
    async markOfflineSessionExpired(accountId) {
      await transaction('readwrite', async stores => {
        const account = await activeAccount(stores, accountId)
        if (account) await requestValue(stores.accounts.put({ ...account, sessionExpired: true }))
      })
      changed()
    },
    async replayOfflineCreates<C extends object>(user: AuthUser, submit: (body: C & { operationId: string; accountId: number }) => Promise<unknown>) {
      const state = await store.readOfflineState<unknown, C>(user.id)
      if (!state || !user.active || user.must_change_password) return { succeeded: [], failed: [], blocked: 'account' }
      if (state.sessionExpired) return { succeeded: [], failed: [], blocked: 'session' }
      if (replaying) return replayAccount === user.id ? replaying : { succeeded: [], failed: [], blocked: 'account' }
      replayAccount = user.id
      replaying = (async () => {
        const result: ReplayResult = { succeeded: [], failed: [], blocked: null }
        for (const item of state.pending) {
          const pending = await transaction('readwrite', async stores => {
            await assertUnlocked(stores)
            const account = await activeAccount(stores, user.id)
            if (!account) { result.blocked = 'account'; return null }
            if (account.sessionExpired) { result.blocked = 'session'; return null }
            const current = await requestValue(stores.pending.get(item.operationId)) as PendingCreate<C> | undefined
            if (!current || current.accountId !== user.id) return null
            await requestValue(stores.pending.put({ ...current, mayHaveReachedServer: true, updatedAt: Date.now() }))
            return current
          })
          if (result.blocked) break
          if (!pending) continue
          changed()
          try {
            // Submit must reject all non-2xx responses. A successful replay with expense:null is still acknowledged.
            await submit({ ...pending.input, operationId: pending.operationId, accountId: user.id })
          } catch (error) {
            const failure = failureOf(error)
            result.failed.push(pending.operationId)
            await transaction('readwrite', async stores => {
              const current = await requestValue(stores.pending.get(pending.operationId)) as PendingCreate<C> | undefined
              const account = await activeAccount(stores, user.id)
              if (!current || !account) return
              const uncertain = failure.kind !== 'item' || failure.code === 'operation_conflict'
              await requestValue(stores.pending.put({ ...current, error: failure, mayHaveReachedServer: uncertain, updatedAt: Date.now() }))
              if (failure.kind === 'session') await requestValue(stores.accounts.put({ ...account, sessionExpired: true }))
            })
            changed()
            if (failure.kind === 'session') { result.blocked = failure.code === 'account_mismatch' ? 'account' : 'session'; break }
            if (failure.kind === 'network') { result.blocked = 'network'; break }
            continue
          }
          // Persist acknowledgement separately: an IDB error must not be mistaken for a rejected server write.
          await transaction('readwrite', async stores => {
            const current = await requestValue(stores.pending.get(pending.operationId)) as PendingCreate<C> | undefined
            if (current?.accountId === user.id) await requestValue(stores.pending.delete(pending.operationId))
          })
          result.succeeded.push(pending.operationId)
          changed()
        }
        return result
      })()
      try { return await replaying } finally { replaying = null; replayAccount = null }
    },
    async getOfflineLogoutState(accountId) {
      return transaction('readonly', async stores => {
        if (!await activeAccount(stores, accountId)) throw new Error('Akun lokal berbeda.')
        // Logout clears every retained account, so confirmation covers every pending entry without exposing its contents.
        return { pendingCount: await requestValue(stores.pending.count()) }
      })
    },
    async logoutWithOfflineGuard(accountId, confirmDiscard, logout) {
      const lease: LogoutLease = { token: crypto.randomUUID(), until: Date.now() + 300_000 }
      const pendingCount = await transaction('readwrite', async stores => {
        await requireAccount(stores, accountId)
        await requestValue(stores.meta.put({ key: 'logout', value: lease }))
        return requestValue(stores.pending.count())
      })
      try {
        if (pendingCount > 0 && !await confirmDiscard(pendingCount)) return false
        await transaction('readonly', async stores => {
          const current = await metaValue<LogoutLease>(stores, 'logout')
          if (current?.token !== lease.token || current.until <= Date.now()) throw new Error('Konfirmasi keluar kedaluwarsa. Coba lagi.')
        })
        await logout()
        await transaction('readwrite', async stores => {
          const current = await metaValue<LogoutLease>(stores, 'logout')
          if (current?.token !== lease.token || current.until <= Date.now()) throw new Error('Konfirmasi keluar kedaluwarsa. Data lokal belum dihapus; coba lagi.')
          await requestValue(stores.accounts.clear())
          await requestValue(stores.pending.clear())
          await requestValue(stores.meta.clear())
        })
        if (databaseName === DEFAULT_DATABASE) await clearOfflineShell()
        changed()
        return true
      } finally {
        await transaction('readwrite', async stores => {
          const current = await metaValue<LogoutLease>(stores, 'logout')
          if (current?.token === lease.token) await requestValue(stores.meta.delete('logout'))
        })
      }
    },
    subscribeOfflineChanges(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async close() {
      closed = true
      channel?.close()
      listeners.clear()
      if (database) (await database).close()
    },
  }
  return store
}

const defaultStore = createOfflineStore(DEFAULT_DATABASE)
export const retainOfflineIdentity = defaultStore.retainOfflineIdentity
export const readOfflineState = defaultStore.readOfflineState
export const saveOfflineSnapshot = defaultStore.saveOfflineSnapshot
export const enqueueOfflineCreate = defaultStore.enqueueOfflineCreate
export const updateOfflineCreate = defaultStore.updateOfflineCreate
export const removeOfflineCreate = defaultStore.removeOfflineCreate
export const replayOfflineCreates = defaultStore.replayOfflineCreates
export const markOfflineSessionExpired = defaultStore.markOfflineSessionExpired
export const getOfflineLogoutState = defaultStore.getOfflineLogoutState
export const logoutWithOfflineGuard = defaultStore.logoutWithOfflineGuard
export const subscribeOfflineChanges = defaultStore.subscribeOfflineChanges

const CACHE_PREFIX = 'catatbareng-shell-'
async function sendWorkerMessage(worker: ServiceWorker, message: object): Promise<void> {
  const channel = new MessageChannel()
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const timer = setTimeout(() => reject(new Error('Penyimpanan aplikasi offline belum siap. Coba lagi saat tersambung.')), 20_000)
  channel.port1.onmessage = event => event.data?.ok ? resolve() : reject(new Error('Penyimpanan aplikasi offline gagal.'))
  worker.postMessage(message, [channel.port2])
  try { await promise } finally { clearTimeout(timer); channel.port1.close(); channel.port2.close() }
}

async function clearOfflineShell(): Promise<void> {
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (registration?.active) await sendWorkerMessage(registration.active, { type: 'CATATBARENG_CLEAR_SHELL' })
  }
  if ('caches' in globalThis) {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX)).map(key => caches.delete(key)))
  }
}

/** Observed production resources only; never cache Vite development modules or auth/admin/API responses. */
export async function registerOfflineWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return null
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  const ready = await navigator.serviceWorker.ready
  const resources = new Set<string>([
    ...performance.getEntriesByType('resource').map(entry => entry.name),
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]')).map(script => script.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"],link[rel="modulepreload"]')).map(link => link.href),
  ])
  const worker = ready.active ?? registration.active
  if (!worker) throw new Error('Service worker aplikasi belum aktif.')
  await sendWorkerMessage(worker, { type: 'CATATBARENG_WARM_SHELL', assets: [...resources] })
  return registration
}
