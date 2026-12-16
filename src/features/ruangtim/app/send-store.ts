import { useEffect, useSyncExternalStore } from 'react'
import { RequestError } from '@/ui/shared'
import type { Message } from '../contract-comm'
import type { RichDoc } from '../richtext'
export type SendContent =
  | { kind: 'message'; text: string; mentions: number[]; replyTo: Message['replyTo'] }
  | { kind: 'comment'; content: RichDoc; parentId: number | null }
  | { kind: 'upload'; file: File; voice: boolean; text: string; replyTo: Message['replyTo'] }

export type PendingSend = {
  clientId: string
  owner: number
  path: string
  createdAt: number
  status: 'pending' | 'confirmed' | 'failed'
  serverId?: number
  error?: string
  retryable: boolean
  content: SendContent
}

type ServerSend = { id: number; clientId?: string }
export function sendStore(ownerId: () => number | undefined, isDown: () => boolean,
  write: (path: string, method: string, body: unknown) => Promise<{ id: number }>) {
  const entries = new Map<string, PendingSend>()
  const listeners = new Set<() => void>()
  let revision = 0
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
  const snapshot = () => revision
  function changed() { revision++; for (const listener of listeners) listener() }

  /** Session/access resets also invalidate outstanding responses; nothing here is persisted or replayed. */
  function clearSends() { entries.clear(); changed() }

  function getSends(path: string): PendingSend[] {
    const owner = ownerId()
    return [...entries.values()].filter(entry => entry.owner === owner && entry.path === path)
  }

  function matches(entry: PendingSend, server: readonly ServerSend[]) {
    return server.some(item => item.clientId === entry.clientId) || (entry.serverId !== undefined && server.some(item => item.id === entry.serverId))
  }

  function reconcileSends(path: string, server: readonly ServerSend[]) {
    let removed = false
    for (const entry of getSends(path)) {
      if (matches(entry, server)) { entries.delete(entry.clientId); removed = true }
    }
    if (removed) changed()
  }

  function useSends(path: string, server: readonly ServerSend[] = []) {
    const version = useSyncExternalStore(subscribe, snapshot, snapshot)
    useEffect(() => { reconcileSends(path, server) }, [path, server, version])
    // Filter during render too: a socket GET may beat both the POST and the reconciliation effect.
    return getSends(path).filter(entry => !matches(entry, server))
  }

  function requireConnection() {
    if (isDown() || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw new Error('Kamu sedang offline. Draf tetap di sini; kirim setelah tersambung.')
    const owner = ownerId()
    if (owner === undefined) throw new Error('Sesi berakhir. Masuk lagi sebelum mengirim.')
    return owner
  }

  async function perform(entry: PendingSend) {
    const content = entry.content
    let body: unknown
    if (content.kind === 'upload') {
      const form = new FormData()
      form.set('file', content.file)
      if (content.text) form.set('text', content.text)
      if (content.replyTo) form.set('replyToId', String(content.replyTo.id))
      if (content.voice) form.set('voice', '1')
      body = form
    } else if (content.kind === 'message') {
      body = { clientId: entry.clientId, text: content.text, mentions: content.mentions, replyToId: content.replyTo?.id ?? null }
    } else {
      body = { clientId: entry.clientId, content: content.content, parentId: content.parentId }
    }
    try {
      const result = await write(content.kind === 'upload' ? entry.path.replace(/\/messages$/, '/files') : entry.path, 'POST', body)
      if (entries.get(entry.clientId) !== entry || ownerId() !== entry.owner) return
      entries.set(entry.clientId, { ...entry, status: 'confirmed', serverId: result.id })
    } catch (error) {
      if (entries.get(entry.clientId) !== entry || ownerId() !== entry.owner) return
      const retryable = content.kind !== 'upload' && (!(error instanceof RequestError) || error.status >= 500 || [408, 423, 429].includes(error.status))
      entries.set(entry.clientId, { ...entry, status: 'failed', retryable, error: error instanceof Error ? error.message : 'Gagal mengirim. Coba lagi.' })
    }
    changed()
  }

  /** Synchronous acceptance lets the composer clear only its submitted snapshot, before the next keystroke. */
  function sendEntry(path: string, content: SendContent): PendingSend {
    const owner = requireConnection()
    const entry: PendingSend = {
      clientId: crypto.randomUUID(), owner, path, createdAt: Date.now(), status: 'pending', retryable: content.kind !== 'upload',
      content: content.kind === 'upload' ? { ...content, replyTo: content.replyTo && { ...content.replyTo } } : structuredClone(content),
    }
    entries.set(entry.clientId, entry)
    changed()
    void perform(entry)
    return entry
  }

  function retrySend(clientId: string) {
    const entry = entries.get(clientId)
    if (!entry || entry.owner !== ownerId() || entry.status !== 'failed' || !entry.retryable) return
    requireConnection()
    const pending: PendingSend = { ...entry, status: 'pending', error: undefined }
    entries.set(clientId, pending)
    changed()
    void perform(pending)
  }

  function dismissSend(clientId: string) {
    const entry = entries.get(clientId)
    if (!entry || entry.owner !== ownerId() || entry.status === 'pending') return
    entries.delete(clientId)
    changed()
  }
  return { clearSends, getSends, reconcileSends, useSends, sendEntry, retrySend, dismissSend }
}
