/** @jsxImportSource react */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { createStore, type Creation, type CreationRow } from './create-store'
import { cachedMe } from './me'
import { isDown } from './offline'
import { write } from './write'
import { act } from './tasks'

/** Keep the same ID only for the same unacknowledged submission. A changed form is new work. */
export function useCreateRequest() {
  const attempt = useRef<{ path: string; payload: string; clientId: string } | null>(null)
  return async (path: string, body: Record<string, unknown>) => {
    const payload = JSON.stringify(body)
    if (attempt.current?.path !== path || attempt.current.payload !== payload) {
      attempt.current = { path, payload, clientId: crypto.randomUUID() }
    }
    const current = attempt.current
    const result = await act<{ id: number }>(path, 'POST', { ...body, clientId: current.clientId })
    if (result && attempt.current === current) attempt.current = null
    return result
  }
}

const notices = new Set<string>()
const creates = createStore(() => cachedMe()?.id, (path, method, body) => {
  if (isDown() || !navigator.onLine) throw new Error('Kamu sedang offline. Coba lagi setelah tersambung.')
  return write(path, method, body)
}, row => {
  if (!row.notify) return
  const id = row.clientId
  const clear = () => { notices.delete(id) }
  if (row.status === 'pending') {
    notices.add(id)
    toast.loading(`Menyimpan “${row.name}”…`, { id })
  } else if (row.status === 'failed') {
    toast.error(`Gagal menyimpan “${row.name}”.`, { id, description: row.error, duration: Infinity,
      action: row.retryable ? { label: 'Coba lagi', onClick: event => { event.preventDefault(); creates.retry(id) } } : undefined,
      cancel: { label: 'Tutup', onClick: () => { creates.dismiss(id); clear() } }, onDismiss: clear })
  } else {
    toast.dismiss(id)
    clear()
  }
})

export function clearCreates() {
  creates.clear()
  for (const id of notices) toast.dismiss(id)
  notices.clear()
}

export function create(draft: Creation) {
  if (isDown() || !navigator.onLine || !cachedMe()) {
    toast.error('Periksa koneksi dan sesi sebelum menyimpan.')
    return false
  }
  creates.add(draft)
  return true
}

export function useCreations(kind: Creation['kind'], parent: number, server: readonly { id: number; clientId?: string }[]) {
  const entries = useSyncExternalStore(creates.subscribe, creates.snapshot)
  useEffect(() => { creates.reconcile(kind, parent, server) }, [kind, parent, server, entries])
  return creates.rows(kind, parent, server)
}

export function PendingRow({ row, className }: { row: CreationRow; className?: string }) {
  return <div className={cn('min-w-0 shrink-0 rounded-lg border border-dashed bg-card p-2.5 text-sm', className)}>
    <p className="font-medium break-words">{row.name}</p>
    {row.status === 'failed' ? <>
      <p role="alert" className="text-xs text-destructive">Gagal menyimpan. {row.error}</p>
      <div className="mt-1 flex gap-1">
        {row.retryable && <Button type="button" size="sm" variant="outline" onClick={() => creates.retry(row.clientId)}>Coba lagi</Button>}
        <Button type="button" size="sm" variant="ghost" onClick={() => { creates.dismiss(row.clientId); toast.dismiss(row.clientId); notices.delete(row.clientId) }}>Tutup</Button>
      </div>
    </> : <span role="status" className="text-xs text-muted-foreground">{row.status === 'pending' ? 'Menyimpan…' : 'Tersimpan'}</span>}
  </div>
}
