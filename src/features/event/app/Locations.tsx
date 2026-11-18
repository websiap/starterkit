/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { LIMITS, type Location } from '../contract'
import { errorMessage, useCanManage } from './format'

/** `/app/lokasi`: venues saved for reuse. An event copies a location's fields when the organizer picks it. */
export default function Locations() {
  const canManage = useCanManage()
  const { data, error } = useQuery<Location[]>({ queryKey: ['/api/lokasi'] })
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Location | 'new' | null>(null)
  const [removing, setRemoving] = useState<Location | null>(null)
  const shown = (data ?? []).filter((l) => `${l.name} ${l.address}`.toLowerCase().includes(q.trim().toLowerCase()))

  return <div className="space-y-6">
    <PageHeader title="Lokasi" description="Tempat yang sering dipakai. Pilih saat mengatur lokasi acara agar tidak mengetik ulang."
      actions={canManage && <Button onClick={() => setEditing('new')}><Plus />Tambah lokasi</Button>} />
    {data && data.length > 0 && <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className="h-9 pl-8" value={q} placeholder="Cari nama atau alamat…" aria-label="Cari lokasi" onChange={(e) => setQ(e.target.value)} />
    </div>}
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    {data && data.length === 0 && <EmptyState icon={MapPin} title="Belum ada lokasi tersimpan" description="Simpan aula, gedung, atau tempat yang sering Anda pakai."
      action={canManage && <Button onClick={() => setEditing('new')}><Plus />Tambah lokasi</Button>} />}
    {data && data.length > 0 && <ul className="divide-y rounded-xl border bg-card">
      {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Tidak ada lokasi yang cocok.</li>}
      {shown.map((location) => <li key={location.id} className="flex items-center gap-3 px-4 py-3">
        <MapPin className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1"><p className="font-medium">{location.name}</p><p className="truncate text-sm text-muted-foreground">{location.address || 'Alamat belum diisi'}</p></div>
        <span className="hidden text-sm text-muted-foreground sm:block">{location.event_count ? `${location.event_count} acara` : 'Belum dipakai'}</span>
        <RowActions label={`Aksi untuk ${location.name}`} actions={[
          { label: 'Buka peta', icon: ExternalLink, to: location.maps_url, external: true, hidden: !location.maps_url },
          { label: 'Ubah', icon: Pencil, hidden: !canManage, onSelect: () => setEditing(location) },
        ]} danger={canManage ? [{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(location) }] : []} />
      </li>)}
    </ul>}
    {editing && <LocationDialog location={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.name ?? ''}”?`} description="Acara yang memakai lokasi ini tidak berubah."
      onConfirm={async () => { if (removing) { await request(`/api/admin/lokasi/${removing.id}`, 'DELETE'); toast.success('Lokasi dihapus.') } }} />
  </div>
}

function LocationDialog({ location, onClose }: { location: Location | null; onClose: () => void }) {
  const [name, setName] = useState(location?.name ?? '')
  const [address, setAddress] = useState(location?.address ?? '')
  const [maps, setMaps] = useState(location?.maps_url ?? '')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await request(location ? `/api/admin/lokasi/${location.id}` : '/api/admin/lokasi', location ? 'PUT' : 'POST', { name, address, maps_url: maps })
      toast.success('Lokasi disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>{location ? 'Ubah lokasi' : 'Lokasi baru'}</DialogTitle><DialogDescription>Mengubah lokasi tidak mengubah acara yang sudah memakainya.</DialogDescription></DialogHeader>
        <div className="space-y-2"><Label htmlFor="loc-name">Nama tempat</Label><Input id="loc-name" required autoFocus maxLength={LIMITS.venueName} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="loc-address">Alamat</Label><Textarea id="loc-address" rows={2} maxLength={LIMITS.address} value={address} onChange={(e) => setAddress(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="loc-maps">Tautan peta</Label><Input id="loc-maps" type="url" maxLength={LIMITS.url} placeholder="https://maps.app.goo.gl/…" value={maps} onChange={(e) => setMaps(e.target.value)} /></div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
