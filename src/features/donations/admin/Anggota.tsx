/** @jsxImportSource react */
// The administrator's member list: who is CS (and whether CS may mark donations paid), whose number is verified, and
// parties kept after their login was deleted. Creating accounts stays on "Pengguna"; password resets are requested
// here (CS records the confirmed request, an administrator sets the temporary password).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import type { Member } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'
import { showNumber } from '@/features/donations/contract'
import { RequestResetDialog, ResetRequests } from './Reset'

const KIND: Record<Member['kind'], { label: string; variant: 'default' | 'secondary' | 'outline' }> = {
  admin: { label: 'Admin', variant: 'default' },
  cs: { label: 'CS', variant: 'secondary' },
  member: { label: 'Member', variant: 'outline' },
  none: { label: 'Tanpa akun', variant: 'outline' },
}
const FACETS: Facet[] = [{ id: 'kind', title: 'Peran', options: Object.entries(KIND).map(([value, { label }]) => ({ value, label })) }]

export default function Anggota() {
  const table = useDataTable<Member>({ endpoint: '/api/admin/anggota', facets: FACETS.map(facet => facet.id), defaultSort: 'name' })
  const [resetFor, setResetFor] = useState<{ userId: number; name: string } | null>(null)

  async function staff(member: Member, cs: boolean, canMarkPaid: boolean, message: string) {
    try { await request(`/api/admin/anggota/${member.userId}`, 'PUT', { cs, canMarkPaid }); toast.success(message) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
  }

  const columns: Column<Member>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: m => <div className="min-w-0 leading-tight">
      <p className="break-words font-medium">{m.name}</p>
      {m.whatsapp && <p className="text-sm text-muted-foreground tabular-nums">{showNumber(m.whatsapp)}{m.whatsappVerified && ' · terverifikasi'}</p>}
    </div> },
    { id: 'kind', header: 'Peran', sortable: true, cell: m => <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={KIND[m.kind].variant}>{KIND[m.kind].label}</Badge>
      {m.kind === 'cs' && m.canMarkPaid && <Badge variant="outline">Boleh tandai lunas</Badge>}
      {m.userId !== null && !m.active && <Badge variant="destructive">Nonaktif</Badge>}
    </span> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Anggota</h1>
        <p className="text-sm text-muted-foreground">Atur siapa yang menjadi CS. Akun dibuat atau dinonaktifkan di <Link className="underline" to="/admin/users">Pengguna</Link>; reset kata sandi lewat permintaan CS di bawah.</p></div>
    </div>
    <ResetRequests />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={m => m.key} searchPlaceholder="Cari nama atau nomor…" empty="Belum ada anggota."
      actions={m => m.userId === null || m.kind === 'admin' ? null : <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${m.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{m.name}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {m.kind === 'cs' ? <>
            <DropdownMenuCheckboxItem checked={m.canMarkPaid} onCheckedChange={value => void staff(m, true, value === true, value ? `${m.name} boleh menandai donasi lunas.` : `${m.name} tidak lagi boleh menandai donasi lunas.`)}>Boleh tandai donasi lunas</DropdownMenuCheckboxItem>
            <DropdownMenuItem onSelect={() => void staff(m, false, false, `${m.name} bukan CS lagi.`)}>Cabut peran CS</DropdownMenuItem>
          </> : <DropdownMenuItem disabled={!m.active} onSelect={() => void staff(m, true, false, `${m.name} sekarang CS.`)}>Jadikan CS</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!m.active} onSelect={() => { if (m.userId !== null) setResetFor({ ...m, userId: m.userId }) }}>Ajukan reset kata sandi…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />
    {resetFor && <RequestResetDialog member={resetFor} onClose={() => setResetFor(null)} />}
  </div>
}
