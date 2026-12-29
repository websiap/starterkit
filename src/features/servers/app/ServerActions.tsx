/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { KeyRound, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Server } from '@/features/servers/contract'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { NewTokenDialog, RenameServerDialog } from './ServerDialogs'

/** An admin's menu for one server: rename, new install command, delete. */
export function ServerActions({ server, afterDelete }: { server: Server; afterDelete?: string }) {
  const [open, setOpen] = useState<'rename' | 'token' | 'delete' | null>(null)
  const navigate = useNavigate()
  async function remove() {
    await request(`/api/admin/servers/${server.id}`, 'DELETE')
    toast.success(`${server.name} dihapus.`)
    if (afterDelete) navigate(afterDelete)
  }
  return <>
    <RowActions label={`Aksi untuk ${server.name}`}
      actions={[
        { label: 'Ganti nama', icon: Pencil, onSelect: () => setOpen('rename') },
        { label: 'Perintah pemasangan baru', icon: KeyRound, onSelect: () => setOpen('token') },
      ]}
      danger={[{ label: 'Hapus server', icon: Trash2, onSelect: () => setOpen('delete') }]} />
    {open === 'rename' && <RenameServerDialog server={server} onClose={() => setOpen(null)} />}
    {open === 'token' && <NewTokenDialog server={server} onClose={() => setOpen(null)} />}
    <ConfirmDialog open={open === 'delete'} onOpenChange={(value) => { if (!value) setOpen(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${server.name}?`} onConfirm={remove}
      description={'Agent di server langsung terputus dan sesi terminal yang berjalan ditutup. Admin masih bisa membuka riwayat sesi dan rekamannya di "Server yang dihapus" pada halaman Server, sampai 90 hari setelah sesi berakhir. Untuk membersihkan server, jalankan sudo websiap-agent uninstall di sana.'} />
  </>
}
