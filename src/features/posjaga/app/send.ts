// Sends the outbox: operations in order, then the files of a shift, then its submission. No browser API beyond `fetch`
// and `Blob`, so tests run it against the real Worker with a store in memory.
import { MAX_BATCH_BYTES, MAX_OPS, type OfficerState, type Op, type OpResult } from '../contract'
import { shiftOf, type FileEntry, type QueuedFile, type QueuedOp } from './queue'

export type Store = {
  ops(userId: number): Promise<QueuedOp[]>
  files(userId: number): Promise<FileEntry[]>
  file(id: string): Promise<QueuedFile | null>
  /** Marks operations after an answer. */
  mark(results: { seq: number; status: QueuedOp['status']; error?: string }[]): Promise<void>
  markFile(id: string, error: string | null): Promise<void>
  removeFile(id: string): Promise<void>
  /** Replaces the snapshot and, in the same step, forgets the operations it already shows. */
  saveSnapshot(userId: number, state: OfficerState, shown: number[]): Promise<void>
}

/** How a round ended. `offline`: no answer; `auth`: signed out or another account; `error`: the server failed. */
export type Outcome = { phase: 'ok' | 'offline' | 'auth' | 'error'; message?: string }
class Stop extends Error {
  constructor(readonly outcome: Outcome) { super(outcome.message) }
}

const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** The next operations to send together: within both limits, in order, without a submission. */
export function nextBatch(pending: readonly QueuedOp[]): QueuedOp[] {
  const batch: QueuedOp[] = []
  let bytes = 100
  for (const entry of pending) {
    if (entry.op.type === 'shift.submit' || batch.length >= MAX_OPS) break
    bytes += size(entry.op) + 1
    if (batch.length && bytes > MAX_BATCH_BYTES) break
    batch.push(entry)
  }
  return batch
}

export function sender(store: Store, userId: number, http: typeof fetch) {
  async function ask(path: string, init?: RequestInit): Promise<{ response: Response; data: Record<string, unknown> }> {
    const response = await http(path, init).catch(() => { throw new Stop({ phase: 'offline' }) })
    // A captive portal or a proxy may answer with a page: that is not our server.
    const data = await response.json().catch(() => null) as Record<string, unknown> | null
    if (response.status === 401 || data?.code === 'account') throw new Stop({ phase: 'auth' })
    if (response.status >= 500 || response.status === 429 || !data) throw new Stop({ phase: 'error', message: `Server belum bisa menerima data (${response.status}).` })
    return { response, data }
  }

  /** Sends a batch and records each answer. The server may stop early at a refused shift start. */
  async function send(batch: QueuedOp[]) {
    const { response, data } = await ask('/api/posjaga/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, ops: batch.map((entry) => entry.op) }),
    })
    const results = data.results as OpResult[] | undefined
    const last = results?.length ? batch[results.length - 1] : undefined
    const stopped = last?.op.type === 'shift.start' && results?.at(-1)?.ok === false
    if (!response.ok || !results?.length || results.some((result, index) => result.op_id !== batch[index]?.op.op_id) || (results.length !== batch.length && !stopped)) {
      throw new Stop({ phase: 'error', message: typeof data.error === 'string' ? data.error : 'Jawaban server tidak lengkap. Data tetap tersimpan di HP.' })
    }
    await store.mark(results.map((result, index) => ({ seq: batch[index]!.seq, ...(result.ok ? { status: 'sent' as const } : { status: 'failed' as const, error: result.error }) })))
  }

  /** Uploads files whose record the server has. False when some could not be stored. */
  async function upload(shiftId?: string): Promise<boolean> {
    const unsent = new Set((await store.ops(userId)).filter((entry) => entry.status !== 'sent').flatMap((entry) => recordsOf(entry.op)))
    let complete = true
    for (const entry of await store.files(userId)) {
      if (shiftId !== undefined && entry.input.shift_id !== shiftId) continue
      if (entry.error || unsent.has(entry.input.owner_id)) { complete = false; continue }
      const file = await store.file(entry.id)
      if (!file) continue
      const form = new FormData()
      for (const key of ['kind', 'shift_id', 'owner_type', 'owner_id'] as const) form.set(key, file.input[key])
      form.set('user_id', String(userId))
      form.set('file', file.blob, 'file')
      if (file.thumb) form.set('thumb', file.thumb, 'thumb')
      const { response, data } = await ask(`/api/posjaga/files/${file.id}`, { method: 'PUT', body: form })
      if (response.ok) await store.removeFile(file.id)
      else {
        complete = false
        await store.markFile(file.id, typeof data.error === 'string' ? data.error : 'File ditolak server.')
      }
    }
    return complete
  }

  /** Sends everything that may be sent now. What depends on a refused entry stays. */
  async function drain() {
    for (;;) {
      const queue = await store.ops(userId)
      const refusedStarts = new Set(queue.filter((entry) => entry.status === 'failed' && entry.op.type === 'shift.start').map((entry) => shiftOf(entry.op)))
      const pending = queue.filter((entry) => entry.status === 'pending' && !refusedStarts.has(shiftOf(entry.op)))
      const batch = nextBatch(pending)
      if (batch.length) { await send(batch); continue }
      const submit = pending[0]
      if (!submit) break
      // A report goes last and alone: after its files, and only when nothing of its shift was refused.
      const shiftId = shiftOf(submit.op)
      if (queue.some((entry) => entry.status === 'failed' && shiftOf(entry.op) === shiftId) || !await upload(shiftId)) break
      await send([submit])
    }
    await upload()
  }

  async function refresh() {
    const shown = (await store.ops(userId)).filter((entry) => entry.status === 'sent').map((entry) => entry.seq)
    const { response, data } = await ask('/api/posjaga/state')
    if (!response.ok) throw new Stop({ phase: 'error', message: 'Data terbaru belum bisa dimuat.' })
    await store.saveSnapshot(userId, data as unknown as OfficerState, shown)
  }

  /** One round: send, then load what the server has now. Never throws for a network or server failure. */
  return async function round(): Promise<Outcome> {
    try {
      await drain()
      await refresh()
      return { phase: 'ok' }
    } catch (error) {
      if (error instanceof Stop) return error.outcome
      throw error
    }
  }
}

/** Ids of the records an operation makes that files may belong to. */
const recordsOf = (op: Op): string[] => op.type === 'incident.record' ? [op.payload.id, ...(op.payload.update ? [op.payload.update.id] : [])]
  : op.type === 'guest.arrive' || op.type === 'incident.update' ? [op.payload.id] : []
