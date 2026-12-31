/** @jsxImportSource react */
import { useState } from 'react'
import { AlertTriangle, Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import type { EnrollTicket, Server } from '@/features/servers/contract'
import { SERVER_NAME_MAX } from '@/features/servers/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { formatDateTime } from './format'

/** Adds a server, then shows its install command. */
export function AddServerDialog({ onClose }: { onClose: () => void }) {
  const [ticket, setTicket] = useState<EnrollTicket | null>(null)
  if (ticket) return <InstallCommandDialog ticket={ticket} onClose={onClose} />
  return <FormDialog title="Tambah server" description="Beri nama server. Setelah itu Anda mendapat satu perintah untuk dijalankan di server tersebut."
    submit="Tambah" busyLabel="Menambah…" onClose={onClose}
    onSubmit={async (data) => setTicket(await request<EnrollTicket>('/api/admin/servers', 'POST', { name: data.get('name') }))}>
    <div className="grid gap-2">
      <Label htmlFor="server-name">Nama</Label>
      <Input id="server-name" name="name" required maxLength={SERVER_NAME_MAX} placeholder="mis. VPS produksi" autoFocus />
    </div>
  </FormDialog>
}

/** The one-time install command: shown once, valid 15 minutes. */
export function InstallCommandDialog({ ticket, onClose }: { ticket: EnrollTicket; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const reinstall = ticket.server.enrolled
  async function copy() {
    try { await navigator.clipboard.writeText(ticket.command); setCopied(true) } catch { toast.error('Tidak bisa menyalin. Salin perintah secara manual.') }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{reinstall ? `Pasang ulang agent di ${ticket.server.name}` : `Pasang agent di ${ticket.server.name}`}</DialogTitle>
        <DialogDescription>
          {reinstall
            ? `Perintah ini hanya dipakai jika agent rusak, terhapus, atau server dipindahkan. Perintah hanya ditampilkan sekali dan berlaku sampai ${formatDateTime(ticket.expires_at)}. Agent lama tetap aktif sampai agent baru tersambung.`
            : `Jalankan perintah ini di server (Linux dengan systemd, amd64 atau arm64). Perintah hanya ditampilkan sekali dan berlaku sampai ${formatDateTime(ticket.expires_at)}. Server tidak perlu IP publik: agent yang menghubungi aplikasi ini.`}
        </DialogDescription>
      </DialogHeader>
      {reinstall && <Alert variant="destructive" role="alert">
        <AlertTriangle />
        <AlertDescription>Jangan jalankan perintah ini di terminal aplikasi ini. Gunakan SSH atau konsol provider VPS. Hak akses dan riwayat sesi tetap tersimpan.</AlertDescription>
      </Alert>}
      <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs select-all whitespace-pre-wrap break-all">{ticket.command}</pre>
      <DialogFooter>
        <Button variant="outline" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Tersalin' : 'Salin perintah'}</Button>
        <Button onClick={onClose}>Selesai</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export function RenameServerDialog({ server, onClose }: { server: Server; onClose: () => void }) {
  return <FormDialog title="Ganti nama server" description="Nama hanya tampil di aplikasi ini." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => { await request(`/api/admin/servers/${server.id}`, 'PATCH', { name: data.get('name') }); toast.success('Nama server disimpan.'); onClose() }}>
    <div className="grid gap-2">
      <Label htmlFor="server-rename">Nama</Label>
      <Input id="server-rename" name="name" required maxLength={SERVER_NAME_MAX} defaultValue={server.name} autoFocus />
    </div>
  </FormDialog>
}

/** Asks for a new install command (reinstall, or an expired one): old credential stays valid until the new agent connects. */
export function NewTokenDialog({ server, onClose }: { server: Server; onClose: () => void }) {
  const [ticket, setTicket] = useState<EnrollTicket | null>(null)
  if (ticket) return <InstallCommandDialog ticket={ticket} onClose={onClose} />
  return <FormDialog title={server.enrolled ? 'Pasang ulang agent' : 'Buat perintah pemasangan baru'} busyLabel="Membuat…" submit="Buat perintah" onClose={onClose}
    description={server.enrolled
      ? 'Gunakan hanya jika agent rusak, terhapus, atau server dipindahkan. Untuk sekadar memperbarui agent, pakai tombol atau perintah Perbarui agent agar pengaturan dan akses tetap sama.'
      : 'Perintah sebelumnya yang belum dipakai tidak berlaku lagi.'}
    onSubmit={async () => setTicket(await request<EnrollTicket>(`/api/admin/servers/${server.id}/token`, 'POST'))}>
    {server.enrolled && <Alert variant="destructive" role="alert">
      <AlertTriangle />
      <AlertDescription>Jangan jalankan perintah ini di terminal aplikasi ini. Gunakan SSH atau konsol provider VPS. Agent lama tetap aktif sampai agent baru tersambung, jadi server tidak terputus jika pemasangan berhenti di tengah jalan.</AlertDescription>
    </Alert>}
  </FormDialog>
}
