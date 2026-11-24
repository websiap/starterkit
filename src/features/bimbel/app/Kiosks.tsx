/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MonitorSmartphone, Plus, RefreshCcw } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import type { KioskDevice, KioskLookup } from '../contract'
import { branchParam, useBranch } from './branch'
import { Field } from './fields'

const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const ago = (iso: string | null) => {
  if (!iso) return 'Belum pernah'
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return minutes < 2 ? 'Baru saja' : minutes < 60 ? `${minutes} menit lalu` : stamp.format(new Date(iso))
}

function PairDialog({ branchId, onClose }: { branchId: number | null; onClose: () => void }) {
  const { me, pusat } = useBranch()
  const [code, setCode] = useState('')
  const [branch, setBranch] = useState(branchId ? String(branchId) : '')
  const clean = code.toUpperCase().replace(/[\s-]/g, '')
  const lookup = useQuery<KioskLookup>({ queryKey: [`/api/bimbel/kiosks/lookup?code=${clean}`], enabled: clean.length === 8, retry: false })
  return (
    <FormDialog title="Pasangkan perangkat" description="Buka /kiosk di layar cabang, lalu ketik kode 8 karakter yang tampil di sana."
      submit="Pasangkan" busyLabel="Memasangkan…" canSubmit={clean.length === 8 && !!lookup.data && (!pusat || !!branch)} onClose={onClose}
      onSubmit={async (data) => { await request('/api/bimbel/kiosks/approve', 'POST', { code: clean, name: data.get('name'), ...(pusat ? { branchId: Number(branch) } : {}) }); toast.success('Perangkat dipasangkan. Layar akan menampilkan QR sebentar lagi.'); onClose() }}>
      <Field label="Kode di layar" htmlFor="kp-code"><Input id="kp-code" value={code} maxLength={9} autoComplete="off" className="font-mono text-xl uppercase tracking-widest" onChange={e => setCode(e.target.value)} /></Field>
      {clean.length === 8 && (lookup.isLoading ? <p className="text-sm text-muted-foreground">Mencari…</p> : lookup.data
        ? <Alert><AlertDescription>Diminta dari <strong>{lookup.data.agent}</strong> pukul {stamp.format(new Date(lookup.data.createdAt))}. Cocokkan dengan layar yang Anda lihat.</AlertDescription></Alert>
        : <Alert variant="destructive"><AlertDescription>Kode tidak ditemukan atau sudah kedaluwarsa.</AlertDescription></Alert>)}
      <Field label="Nama perangkat" htmlFor="kp-name" hint="Misalnya Meja depan."><Input id="kp-name" name="name" required maxLength={60} /></Field>
      {pusat && me && (
        <Field label="Cabang" htmlFor="kp-branch">
          <Select value={branch} onValueChange={setBranch}><SelectTrigger id="kp-branch" className="w-full"><SelectValue placeholder="Pilih cabang" /></SelectTrigger><SelectContent>{me.branches.filter(item => item.active).map(item => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select>
        </Field>
      )}
    </FormDialog>
  )
}

/** Perangkat kiosk: the branch screens, when each was last seen, pairing by code, and revoking. */
export function Kiosks() {
  const { pusat, branchId } = useBranch()
  const query = useQuery<{ items: KioskDevice[] }>({ queryKey: [`/api/bimbel/kiosks${branchParam(branchId)}`], refetchInterval: 30_000 })
  const [pairing, setPairing] = useState(false)
  const [revoking, setRevoking] = useState<KioskDevice | null>(null)
  const [rotating, setRotating] = useState(false)
  const items = query.data?.items ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        {pusat && <Button variant="outline" disabled={branchId === null} onClick={() => setRotating(true)}><RefreshCcw />Ganti rahasia QR</Button>}
        <Button onClick={() => setPairing(true)}><Plus />Pasangkan perangkat</Button>
      </div>
      {query.isLoading ? <Skeleton className="h-32 w-full" /> : items.length === 0 ? (
        <EmptyState icon={MonitorSmartphone} title="Belum ada layar kiosk" description="Buka /kiosk di tablet atau TV cabang, lalu pasangkan dengan kode yang tampil." />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map(device => (
            <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0"><div className="font-medium">{device.name} {device.revoked && <Badge variant="outline">Dicabut</Badge>}</div>
                <div className="text-xs text-muted-foreground">{device.branchName} · dipasang {stamp.format(new Date(device.createdAt))}{device.approvedBy ? ` oleh ${device.approvedBy}` : ''} · terakhir aktif {ago(device.lastSeenAt)}</div></div>
              {!device.revoked && <Button size="sm" variant="outline" onClick={() => setRevoking(device)}>Cabut</Button>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Layar yang hilang atau berpindah tangan sebaiknya segera dicabut. QR yang berganti tiap beberapa detik tetap menjadi bukti kehadiran di tempat.</p>
      {pairing && <PairDialog branchId={branchId} onClose={() => setPairing(false)} />}
      <ConfirmDialog open={revoking !== null} onOpenChange={(open) => { if (!open) setRevoking(null) }} destructive confirmLabel="Cabut" title={`Cabut ${revoking?.name ?? ''}?`}
        description="Layarnya berhenti menampilkan QR dan meminta kode pemasangan baru dalam beberapa detik."
        onConfirm={async () => { await request(`/api/bimbel/kiosks/${revoking!.id}`, 'DELETE'); toast.success('Perangkat dicabut.') }} />
      <ConfirmDialog open={rotating} onOpenChange={setRotating} destructive confirmLabel="Ganti rahasia" title="Ganti rahasia QR cabang ini?" description="Semua layar cabang langsung memakai QR baru dan QR yang sudah difoto tidak berlaku lagi. Pakai ini bila layar bocor."
        onConfirm={async () => { await request(`/api/bimbel/branches/${branchId}/qr-secret`, 'POST', {}); toast.success('Rahasia QR diganti.') }} />
    </div>
  )
}
