// The device's storage (IndexedDB `posjaga`): per account its last snapshot, its outbox, and its files. One account's rows
// are only ever read, sent, or removed for that account.
import type { AuthUser } from '@/features/auth/contract'
import type { OfficerState, Op } from '../contract'
import type { QueuedFile, QueuedOp } from './queue'
import type { Store } from './send'

type Account = { userId: number; user: AuthUser; state: OfficerState | null; savedAt: number | null }
type Tables = 'accounts' | 'ops' | 'files' | 'meta'

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

let opening: Promise<IDBDatabase> | null = null
const open = () => (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('posjaga', 1)
  request.onupgradeneeded = () => {
    const db = request.result
    db.createObjectStore('accounts', { keyPath: 'userId' })
    db.createObjectStore('ops', { keyPath: 'seq', autoIncrement: true }).createIndex('userId', 'userId')
    db.createObjectStore('files', { keyPath: 'id' }).createIndex('userId', 'userId')
    db.createObjectStore('meta')
  }
  request.onsuccess = () => {
    request.result.onversionchange = () => { request.result.close(); opening = null }
    request.result.onclose = () => { opening = null }
    resolve(request.result)
  }
  request.onerror = () => { opening = null; reject(request.error) }
}))

/** Runs `work` in one transaction: everything it writes is stored, or nothing. */
async function transact<T>(tables: Tables[], mode: IDBTransactionMode, work: (table: (name: Tables) => IDBObjectStore) => Promise<T> | T): Promise<T> {
  const transaction = (await open()).transaction(tables, mode)
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Penyimpanan HP menolak data.'))
  })
  finished.catch(() => {})
  try {
    const result = await work((name) => transaction.objectStore(name))
    await finished
    return result
  } catch (error) {
    try { transaction.abort() } catch { /* already finished */ }
    throw error
  }
}
const ofUser = <T>(table: IDBObjectStore, userId: number) => done(table.index('userId').getAll(userId) as IDBRequest<T[]>)

// Accounts ---------------------------------------------------------------------------------------------------------

/** Remembers who is signed in, for opening the app without a connection. */
export const rememberAccount = (user: AuthUser) => transact(['accounts', 'meta'], 'readwrite', async (table) => {
  const known = await done(table('accounts').get(user.id) as IDBRequest<Account | undefined>)
  table('accounts').put({ userId: user.id, user, state: known?.state ?? null, savedAt: known?.savedAt ?? null } satisfies Account)
  table('meta').put(user.id, 'current')
})
/** Nobody is signed in any more. What is unsent stays; a snapshot without unsent work is removed. */
export const forgetCurrent = () => transact(['accounts', 'meta', 'ops', 'files'], 'readwrite', async (table) => {
  const userId = await done(table('meta').get('current') as IDBRequest<number | undefined>)
  table('meta').delete('current')
  if (userId === undefined) return
  const [ops, files] = await Promise.all([ofUser<QueuedOp>(table('ops'), userId), ofUser<QueuedFile>(table('files'), userId)])
  if (!files.length && !ops.some((entry) => entry.status !== 'sent')) {
    table('accounts').delete(userId)
    for (const { seq } of ops) table('ops').delete(seq)
  }
})
export const currentAccount = () => transact(['accounts', 'meta'], 'readonly', async (table) => {
  const userId = await done(table('meta').get('current') as IDBRequest<number | undefined>)
  return userId === undefined ? null : (await done(table('accounts').get(userId) as IDBRequest<Account | undefined>)) ?? null
})
export const accountState = (userId: number) => transact(['accounts'], 'readonly', async (table) =>
  (await done(table('accounts').get(userId) as IDBRequest<Account | undefined>))?.state ?? null)

// Outbox -----------------------------------------------------------------------------------------------------------

export type NewFile = Pick<QueuedFile, 'input' | 'blob' | 'thumb'>
/** Stores operations and their files together. Rejects when the device cannot keep them (full, private mode). */
export const enqueue = (userId: number, ops: Op[], files: NewFile[] = []) => transact(['ops', 'files'], 'readwrite', (table) => {
  const createdAt = Date.now()
  for (const op of ops) table('ops').add({ userId, op, status: 'pending', createdAt })
  files.forEach((file, index) => table('files').add({ id: file.input.id, userId, ...file, createdAt: createdAt + index } satisfies QueuedFile))
})
export const discard = (seqs: number[], files: string[]) => transact(['ops', 'files'], 'readwrite', (table) => {
  for (const seq of seqs) table('ops').delete(seq)
  for (const id of files) table('files').delete(id)
})
/** Work the server does not have: operations and files of `userId`, and how many belong to other accounts. */
export const unsent = (userId: number) => transact(['ops', 'files'], 'readonly', async (table) => {
  const [ops, files] = await Promise.all([done(table('ops').getAll() as IDBRequest<QueuedOp[]>), done(table('files').getAll() as IDBRequest<QueuedFile[]>)])
  const items = [...ops.filter((entry) => entry.status !== 'sent'), ...files]
  const mine = items.filter((item) => item.userId === userId).length
  return { mine, others: items.length - mine }
})

const bySeq = (a: QueuedOp, b: QueuedOp) => a.seq - b.seq

export const store: Store = {
  ops: async (userId) => (await transact(['ops'], 'readonly', (table) => ofUser<QueuedOp>(table('ops'), userId))).sort(bySeq),
  files: async (userId) => (await transact(['files'], 'readonly', (table) => ofUser<QueuedFile>(table('files'), userId)))
    .sort((a, b) => a.createdAt - b.createdAt).map(({ blob: _, thumb: __, ...entry }) => entry),
  file: async (id) => (await transact(['files'], 'readonly', (table) => done(table('files').get(id) as IDBRequest<QueuedFile | undefined>))) ?? null,
  mark: (results) => transact(['ops'], 'readwrite', async (table) => {
    for (const { seq, status, error } of results) {
      const entry = await done(table('ops').get(seq) as IDBRequest<QueuedOp | undefined>)
      if (entry) table('ops').put({ ...entry, status, error })
    }
  }),
  markFile: (id, error) => transact(['files'], 'readwrite', async (table) => {
    const entry = await done(table('files').get(id) as IDBRequest<QueuedFile | undefined>)
    if (entry) table('files').put({ ...entry, error: error ?? undefined })
  }),
  removeFile: (id) => transact(['files'], 'readwrite', (table) => { table('files').delete(id) }),
  saveSnapshot: (userId, state, shown) => transact(['accounts', 'ops'], 'readwrite', async (table) => {
    const account = await done(table('accounts').get(userId) as IDBRequest<Account | undefined>)
    // Signed out meanwhile: the rows stay for the next login.
    if (!account) return
    table('accounts').put({ ...account, state, savedAt: Date.now() })
    for (const seq of shown) table('ops').delete(seq)
  }),
}

/** Only one tab sends at a time. Without Web Locks, a lease that expires does the same. */
export async function exclusively(userId: number, work: () => Promise<void>): Promise<boolean> {
  const name = `posjaga-send-${userId}`
  if (navigator.locks) return navigator.locks.request(name, { ifAvailable: true }, async (lock) => { if (lock) await work(); return lock !== null })
  const token = crypto.randomUUID()
  const take = () => transact(['meta'], 'readwrite', async (table) => {
    const lease = await done(table('meta').get(name) as IDBRequest<{ token: string; until: number } | undefined>)
    if (lease && lease.token !== token && lease.until > Date.now()) return false
    table('meta').put({ token, until: Date.now() + 30_000 }, name)
    return true
  })
  if (!await take()) return false
  const renew = setInterval(() => void take(), 10_000)
  try { await work() } finally {
    clearInterval(renew)
    await transact(['meta'], 'readwrite', (table) => { table('meta').delete(name) })
  }
  return true
}
