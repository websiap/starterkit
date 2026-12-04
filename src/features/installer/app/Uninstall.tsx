/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, ExternalLink, Loader2, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { canExportBackup, kitNamespaceTitle, type Installation, type Probe, type UninstallResult } from '../contract'
import { activeToken } from '../deploy/connections'
import { NeedsToken } from './Accounts'
import { useConnections } from './Connect'
import { BackupButton, sheetPath } from './Tabs'

// "Hapus aplikasi" in the sheet's danger zone: deletes the Worker and its data from the member's Cloudflare account
// (POST /api/installations/uninstall), after a backup is confirmed and the Worker's name typed.

/** What the member is told once the app is gone: what was kept or could not be removed. */
export function uninstallSummary(installation: Installation, result: UninstallResult): string {
  const notes: string[] = []
  if (result.buckets.length) notes.push(`Bucket R2 dibiarkan: ${result.buckets.join(', ')}. Hapus lewat dasbor Cloudflare bila isinya tidak dibutuhkan lagi.`)
  if (result.indexes.length) notes.push(`Indeks Vectorize dibiarkan: ${result.indexes.join(', ')}. Hapus lewat dasbor Cloudflare bila tidak dibutuhkan lagi.`)
  if (result.domains.length) notes.push(`Domain belum terlepas: ${result.domains.join(', ')}. Lepaskan di dasbor Cloudflare (Workers › Domains).`)
  if (result.kit === 'failed') notes.push(`Kit pemulihan gagal dihapus: hapus namespace KV ${kitNamespaceTitle(installation.worker_name)} di dasbor Cloudflare.`)
  if (result.kit === 'kept') notes.push(`Kit pemulihan tetap ada di namespace KV ${kitNamespaceTitle(installation.worker_name)}.`)
  return notes.join(' ')
}

export function UninstallSection({ installation, probe, onBusy, onDone }: { installation: Installation; probe: Probe | undefined; onBusy: (busy: boolean) => void; onDone: (result: UninstallResult) => void }) {
  const [open, setOpen] = useState(false)
  if (!open) return <Button variant="outline" size="sm" className="text-destructive" onClick={() => setOpen(true)}><Trash2 />Hapus aplikasi…</Button>
  return <div className="self-stretch"><NeedsToken accountId={installation.account_id} accountName={installation.account_name} returnTo={sheetPath(installation, 'ringkasan')}>
    <UninstallForm installation={installation} canBackup={!!probe && canExportBackup(probe, installation.usecase)} onBusy={onBusy} onDone={onDone} onCancel={() => setOpen(false)} />
  </NeedsToken></div>
}

function UninstallForm({ installation, canBackup, onBusy, onDone, onCancel }: { installation: Installation; canBackup: boolean; onBusy: (busy: boolean) => void; onDone: (result: UninstallResult) => void; onCancel: () => void }) {
  useConnections()
  const token = activeToken(installation.account_id)
  const queryClient = useQueryClient()
  const [backedUp, setBackedUp] = useState(false)
  const [kit, setKit] = useState(true)
  const [typed, setTyped] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const address = installation.custom_domain ?? installation.host
  const ready = backedUp && typed === installation.worker_name && !!token && !running

  useEffect(() => {
    onBusy(running)
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [running, onBusy])

  async function remove() {
    if (!ready) return
    setRunning(true)
    setError('')
    try {
      const response = await fetch('/api/installations/uninstall', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: installation.id, kit }),
      })
      const result = await response.json<UninstallResult & { error?: string }>()
      if (!response.ok) throw new Error(result.error ?? 'Aplikasi gagal dihapus.')
      setRunning(false)
      await queryClient.invalidateQueries({ queryKey: ['/api/installations'] })
      onDone(result)
    } catch (reason) {
      setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Aplikasi gagal dihapus. Coba lagi.')
      setRunning(false)
    }
  }

  return <div className="space-y-4 rounded-lg border border-destructive/40 p-4">
    <p className="text-sm">Worker <strong>{installation.worker_name}</strong> akan dihapus dari akun Cloudflare <strong>{installation.account_name}</strong>, bersama <strong>seluruh datanya</strong> dan rahasianya. {address} berhenti berjalan. Ini tidak bisa dibatalkan.</p>
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="space-y-3">
      {canBackup ? <BackupButton installation={installation} />
        : <Button asChild size="sm" variant="outline"><a href={`https://${address}/admin/backup`} target="_blank" rel="noreferrer"><ExternalLink />Buka Admin › Backup</a></Button>}
      <div className="flex items-start gap-2">
        <Checkbox id="uninstall-backed-up" checked={backedUp} disabled={running} onCheckedChange={checked => setBackedUp(checked === true)} />
        <Label htmlFor="uninstall-backed-up" className="font-normal">Saya sudah menyimpan backup data aplikasi ini, atau tidak membutuhkannya lagi.</Label>
      </div>
      <div className="flex items-start gap-2">
        <Checkbox id="uninstall-kit" checked={kit} disabled={running} onCheckedChange={checked => setKit(checked === true)} />
        <Label htmlFor="uninstall-kit" className="font-normal">Hapus juga kit pemulihan (namespace KV <code>{kitNamespaceTitle(installation.worker_name)}</code>). Kit berisi rahasia aplikasi ini.</Label>
      </div>
      <p className="text-xs text-muted-foreground">Bucket R2 aplikasi (file unggahan) dan indeks Vectorize-nya tidak dihapus. Hapus sendiri di dasbor Cloudflare bila isinya tidak dibutuhkan lagi.</p>
    </div>
    <div className="space-y-2">
      <Label htmlFor="uninstall-name">Ketik <code>{installation.worker_name}</code> untuk konfirmasi</Label>
      <Input id="uninstall-name" autoComplete="off" spellCheck={false} value={typed} disabled={running} onChange={event => setTyped(event.target.value)} />
    </div>
    <div className="flex flex-wrap gap-2">
      <Button variant="destructive" disabled={!ready} onClick={() => void remove()}>{running ? <Loader2 className="animate-spin" /> : <Trash2 />}Hapus aplikasi</Button>
      <Button variant="ghost" disabled={running} onClick={onCancel}>Batal</Button>
    </div>
  </div>
}
