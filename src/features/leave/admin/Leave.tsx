/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Check, MoreHorizontal, Paperclip, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { StatusBadge, period } from '@/features/leave/app/Leave'
import { LEAVE_TYPES, leaveTypeLabel, type AdminLeaveRequest } from '@/features/leave/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { date, request } from '@/ui/shared'

const FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: [{ value: 'pending', label: 'Menunggu' }, { value: 'approved', label: 'Disetujui' }, { value: 'rejected', label: 'Ditolak' }] },
  { id: 'type', title: 'Jenis', options: LEAVE_TYPES.map((type) => ({ value: type.value, label: type.label })) },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

const columns: Column<AdminLeaveRequest>[] = [
  { id: 'name', header: 'Karyawan', sortable: true, cell: (l) => <span className="flex flex-col"><span className="font-medium">{l.name}</span><span className="text-xs text-muted-foreground">@{l.username}</span></span> },
  { id: 'type', header: 'Jenis', sortable: true, cell: (l) => leaveTypeLabel(l.type) },
  { id: 'start_date', header: 'Tanggal', sortable: true, cell: (l) => <span className="sm:whitespace-nowrap">{period(l.start_date, l.end_date)}</span> },
  { id: 'reason', header: 'Alasan', className: 'max-w-64', cell: (l) => <span className="break-words sm:line-clamp-2" title={l.reason}>{l.reason}</span> },
  { id: 'status', header: 'Status', sortable: true, cell: (l) => <StatusBadge status={l.status} /> },
  { id: 'created_at', header: 'Diajukan', sortable: true, cell: (l) => <span className="text-muted-foreground">{date.format(new Date(l.created_at))}</span> },
]

export default function Leave() {
  const table = useDataTable<AdminLeaveRequest>({ endpoint: '/api/admin/leave', facets: FACET_IDS, defaultSort: '-created_at' })
  const [rejecting, setRejecting] = useState<AdminLeaveRequest | null>(null)
  const [cancelling, setCancelling] = useState<AdminLeaveRequest | null>(null)

  // Open on the requests that wait for a decision. Once only: clearing the filter afterwards is the admin's choice.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!table.state.filters.status?.length) table.update({ filters: { ...table.state.filters, status: ['pending'] } })
  })

  async function decide(leave: AdminLeaveRequest, status: 'approved' | 'rejected') {
    try { await request(`/api/admin/leave/${leave.id}`, 'PUT', { status }); toast.success(status === 'approved' ? `Izin ${leave.name} disetujui.` : `Izin ${leave.name} ditolak.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan keputusan.') }
  }

  async function cancelApproval(leave: AdminLeaveRequest) {
    try { await request(`/api/admin/leave/${leave.id}/approval`, 'DELETE'); toast.success(`Persetujuan izin ${leave.name} dibatalkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal membatalkan persetujuan.') }
  }

  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Izin</h1><p className="text-sm text-muted-foreground">Tinjau pengajuan cuti dan izin. Pengajuan yang disetujui memblokir check-in karyawan pada tanggal tersebut. Persetujuan yang keliru bisa dibatalkan.</p></div>
    <DataTable table={table} columns={columns} facets={FACETS} mobileCards rowKey={(l) => l.id} searchPlaceholder="Cari nama atau username…" empty="Belum ada pengajuan izin."
      actions={(l) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk izin ${l.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {l.status === 'pending' && <>
            <DropdownMenuItem onSelect={() => void decide(l, 'approved')}><Check />Setujui</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setRejecting(l)}><X />Tolak</DropdownMenuItem>
          </>}
          {l.status === 'approved' && <DropdownMenuItem variant="destructive" onSelect={() => setCancelling(l)}><Undo2 />Batalkan persetujuan</DropdownMenuItem>}
          {l.status !== 'rejected' && l.has_attachment && <DropdownMenuSeparator />}
          {l.has_attachment && <DropdownMenuItem asChild><a href={`/api/leave/${l.id}/attachment`} target="_blank" rel="noreferrer"><Paperclip />Lihat lampiran</a></DropdownMenuItem>}
          {l.status === 'rejected' && !l.has_attachment && <p className="px-2 py-1.5 text-xs text-muted-foreground">Sudah diputuskan.</p>}
        </DropdownMenuContent>
      </DropdownMenu>} />

    <AlertDialog open={rejecting !== null} onOpenChange={(open) => { if (!open) setRejecting(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Tolak izin {rejecting?.name}?</AlertDialogTitle>
          <AlertDialogDescription>Keputusan tidak bisa diubah. Karyawan harus mengajukan lagi jika ini keliru.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (rejecting) void decide(rejecting, 'rejected') }}>Tolak</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={cancelling !== null} onOpenChange={(open) => { if (!open) setCancelling(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Batalkan persetujuan izin {cancelling?.name}?</AlertDialogTitle>
          <AlertDialogDescription>Status izin {cancelling && period(cancelling.start_date, cancelling.end_date)} menjadi Ditolak, dan karyawan bisa check-in atau mengajukan lagi pada tanggal itu. Hari kerja yang sudah lewat tanpa absen menjadi &ldquo;Tanpa catatan&rdquo; di rekap.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (cancelling) void cancelApproval(cancelling) }}>Batalkan persetujuan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
