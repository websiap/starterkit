// The officer's data for React: the stored snapshot with the outbox replayed on it, kept current by sending and loading.
import { useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import type { FileInput, Op, OpPayloads, OpType } from '../contract'
import { dependents, describeOp, replay, type FileEntry, type QueuedOp, type View } from './queue'
import { sender, type Outcome } from './send'
import { accountState, discard, enqueue, exclusively, store, unsent, type NewFile } from './store'

export type Live = {
  /** Null until this device has loaded the officer's data once. */
  view: View | null
  ready: boolean
  queue: QueuedOp[]
  files: FileEntry[]
  /** Not at the server yet, refused ones included. */
  unsent: number
  refused: number
  /** Unsent work of other accounts on this device. */
  others: number
  sending: boolean
  outcome: Outcome | null
}

let userId = 0
let live: Live = { view: null, ready: false, queue: [], files: [], unsent: 0, refused: 0, others: 0, sending: false, outcome: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<Live>) => { live = { ...live, ...patch }; for (const listener of listeners) listener() }
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('posjaga')

/** Reads the device's storage again and shows it. */
async function reload() {
  const [snapshot, queue, files, waiting] = await Promise.all([accountState(userId), store.ops(userId), store.files(userId), unsent(userId)])
  set({
    ready: true, queue, files, others: waiting.others, unsent: waiting.mine,
    refused: queue.filter((entry) => entry.status === 'failed').length + files.filter((file) => file.error).length,
    view: snapshot && replay(snapshot, queue, files),
  })
}
async function changed() {
  await reload()
  tabs?.postMessage(userId)
}

let round: Promise<void> | null = null
let again = false
/** Sends what is waiting and loads what is new. Calls during a round run one more afterwards. */
export function sync(): Promise<void> {
  if (round) { again = true; return round }
  round = (async () => {
    do {
      again = false
      set({ sending: true })
      let outcome: Outcome | null = null
      const before = live.unsent
      const run = sender({ ...store, mark: async (results) => { await store.mark(results); await changed() }, removeFile: async (id) => { await store.removeFile(id); await changed() } }, userId, (path, init) => fetch(path, init))
      await exclusively(userId, async () => { outcome = await run() })
      await changed()
      set({ sending: false, ...(outcome ? { outcome } : {}) })
      // Own reports, photos: whatever other pages loaded may have changed.
      if (live.unsent < before) void queryClient.invalidateQueries()
    } while (again)
  })().catch((error: unknown) => set({ sending: false, outcome: { phase: 'error', message: error instanceof Error ? error.message : 'Penyimpanan HP bermasalah.' } }))
    .finally(() => { round = null })
  return round
}

let started = false
/** Starts for the signed-in officer: shows what is stored, then sends and loads. */
export function startLive(user: number) {
  if (started) return
  started = true
  userId = user
  void reload().catch(() => set({ ready: true, outcome: { phase: 'error', message: 'Penyimpanan HP tidak bisa dibuka. Matikan mode penyamaran, lalu muat ulang.' } })).then(() => sync())
  tabs?.addEventListener('message', (event) => { if (event.data === userId) void reload() })
  window.addEventListener('online', () => void sync())
  window.addEventListener('offline', () => set({ outcome: { phase: 'offline' } }))
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync() })
  // Other officers record guests and incidents too, and a failed round is tried again.
  setInterval(() => { if (document.visibilityState === 'visible') void sync() }, 60_000)
}

/** Records something: it is stored on the device before this resolves, and sent in the background. */
export async function write(op: Op, files: NewFile[] = []) {
  try {
    await enqueue(userId, op, describeOp(op, live.view?.guests ?? [], live.view?.incidents ?? []), files)
  } catch (error) {
    throw new Error(error instanceof DOMException && error.name === 'QuotaExceededError'
      ? 'Penyimpanan HP penuh, catatan belum tersimpan. Hapus beberapa file di HP, lalu coba lagi.'
      : 'HP tidak bisa menyimpan catatan ini. Coba lagi, atau buka aplikasi tanpa mode penyamaran.')
  }
  await changed()
  void sync()
}
export const newOp = <T extends OpType>(type: T, payload: OpPayloads[T]): Op => ({ op_id: crypto.randomUUID(), type, payload }) as Op
export const newFile = (input: Omit<FileInput, 'id'>, blob: Blob, thumb: Blob | null = null): NewFile => ({ input: { ...input, id: crypto.randomUUID() }, blob, thumb })

export async function retry(entry: QueuedOp) { await store.mark([{ seq: entry.seq, status: 'pending' }]); await changed(); await sync() }
export async function retryFile(file: FileEntry) { await store.markFile(file.id, null); await changed(); await sync() }
export const discardedWith = (entry: QueuedOp) => dependents(live.queue, live.files, entry)
export async function discardOp(entry: QueuedOp) {
  const gone = discardedWith(entry)
  await discard(gone.ops.map((item) => item.seq), gone.files.map((file) => file.id))
  await changed()
  await sync()
}
export async function discardFile(file: FileEntry) { await discard([], [file.id]); await changed(); await sync() }

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useLive = () => useSyncExternalStore(subscribe, () => live)
