import { RequestError } from '@/ui/shared'

export type Creation = {
  kind: 'card' | 'list' | 'checklist' | 'item' | 'folder'
  parent: number
  name: string
  path: string
  body: Record<string, unknown>
  notify?: boolean
  onSaved?: (id: number, clientId: string) => void
}
export type CreationRow = Creation & {
  clientId: string
  owner: number
  status: 'pending' | 'saved' | 'failed'
  serverId?: number
  error?: string
  retryable?: boolean
}
type RecordId = { id: number; clientId?: string }

/** Serialize appends to the same destination, not typing or unrelated lists. Never write previews to QueryClient. */
export function createStore(ownerId: () => number | undefined,
  write: (path: string, method: string, body: unknown) => Promise<{ id: number }>,
  notify?: (row: CreationRow) => void) {
  let entries: CreationRow[] = []
  const listeners = new Set<() => void>()
  const tails = new Map<string, Promise<void>>()
  function publish(next: CreationRow[]) {
    entries = next
    for (const listener of listeners) listener()
  }
  function rows(kind: Creation['kind'], parent: number, server: readonly RecordId[]) {
    const owner = ownerId()
    return entries.filter(row => row.kind === kind && row.parent === parent && row.owner === owner &&
      !server.some(item => item.clientId === row.clientId || item.id === row.serverId))
  }
  function reconcile(kind: Creation['kind'], parent: number, server: readonly RecordId[]) {
    if (!entries.length) return
    const next = entries.filter(row => {
      if (row.kind !== kind || row.parent !== parent || row.owner !== ownerId()) return true
      const match = server.find(item => item.clientId === row.clientId || item.id === row.serverId)
      if (!match) return true
      if (row.status !== 'saved') {
        notify?.({ ...row, status: 'saved', serverId: match.id })
        row.onSaved?.(match.id, row.clientId)
      }
      return false
    })
    if (next.length !== entries.length) publish(next)
  }
  async function submit(row: CreationRow, previous?: Promise<void>) {
    if (previous) await previous
    if (!entries.includes(row)) return
    let updated: CreationRow
    try {
      if (ownerId() !== row.owner) throw new Error('Periksa koneksi dan sesi sebelum mencoba lagi.')
      const result = await write(row.path, 'POST', { ...row.body, clientId: row.clientId })
      updated = { ...row, body: {}, onSaved: undefined, status: 'saved', serverId: result.id }
    } catch (error) {
      const retryable = !(error instanceof RequestError) || error.status >= 500 || [408, 423, 429].includes(error.status)
      updated = { ...row, status: 'failed', retryable, error: error instanceof Error ? error.message : 'Gagal menyimpan.' }
    }
    if (!entries.includes(row)) return
    publish(entries.map(item => item === row ? updated : item))
    notify?.(updated)
    if (updated.serverId) row.onSaved?.(updated.serverId, row.clientId)
  }
  function start(row: CreationRow) {
    const key = `${row.kind}:${row.parent}`
    publish(entries.some(entry => entry.clientId === row.clientId)
      ? entries.map(entry => entry.clientId === row.clientId ? row : entry) : [...entries, row])
    notify?.(row)
    const result = submit(row, tails.get(key))
    tails.set(key, result)
    void result.finally(() => { if (tails.get(key) === result) tails.delete(key) })
    return row
  }
  function add(draft: Creation) {
    const owner = ownerId()
    if (!owner) throw new Error('Masuk lagi sebelum menyimpan.')
    return start({ ...draft, owner, clientId: crypto.randomUUID(), status: 'pending' })
  }
  function retry(clientId: string) {
    const row = entries.find(item => item.clientId === clientId)
    if (row?.status === 'failed' && row.retryable && row.owner === ownerId()) start({ ...row, status: 'pending', error: undefined })
  }
  function dismiss(clientId: string) {
    publish(entries.filter(row => row.clientId !== clientId || row.status === 'pending'))
  }
  function clear() { tails.clear(); publish([]) }
  return { add, rows, retry, dismiss, clear, reconcile, snapshot: () => entries,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } } }
}
