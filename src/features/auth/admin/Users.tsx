/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, MoreHorizontal, Plus, Shield, Trash2, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthRole, AuthUser, UserStats } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { date, request, type Workspace } from '@/ui/shared'
import { CreateUserDialog, DeleteUserDialog, ResetPasswordDialog } from './UserDialogs'

const FACETS: Facet[] = [
  { id: 'role', title: 'Peran', options: [{ value: 'admin', label: 'Admin' }, { value: 'member', label: 'Member' }] },
  { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

const TILES: { key: keyof UserStats; label: string }[] = [
  { key: 'total', label: 'Total pengguna' },
  { key: 'admins', label: 'Admin' },
  { key: 'inactive', label: 'Nonaktif' },
  { key: 'mustChange', label: 'Wajib ganti sandi' },
]

type Dialog = { kind: 'create' } | { kind: 'password' | 'deactivate' | 'delete'; user: AuthUser }

export default function Users() {
  const { user: me } = useOutletContext<Workspace>()
  const table = useDataTable<AuthUser>({ endpoint: '/api/admin/users', facets: FACET_IDS, defaultSort: '-created_at' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const { data: stats } = useQuery<UserStats>({ queryKey: ['/api/admin/users/stats'] })

  if (me.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>Hanya admin yang dapat mengelola pengguna.</AlertDescription></Alert>

  /** Role and active changes made from the row menu; failures show as a toast. */
  async function change(user: AuthUser, body: { role?: AuthRole; active?: boolean }, message: string) {
    try { await request(`/api/admin/users/${user.id}`, 'PUT', body); toast.success(message) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  function done(message: string, target?: AuthUser) {
    toast.success(message); setDialog(null)
    // Resetting your own password ends your own session.
    if (target?.id === me.id) window.location.assign('/login')
  }

  const columns: Column<AuthUser>[] = [
    { id: 'username', header: 'Pengguna', sortable: true, cell: (u) => <span className="flex items-center gap-2 font-medium">{u.username}{u.id === me.id && <Badge variant="outline">Anda</Badge>}</span> },
    { id: 'role', header: 'Peran', sortable: true, cell: (u) => <Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>{u.role === 'admin' ? 'Admin' : 'Member'}</Badge> },
    { id: 'status', header: 'Status', sortable: true, cell: (u) => <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={u.active ? 'outline' : 'destructive'}>{u.active ? 'Aktif' : 'Nonaktif'}</Badge>
      {u.must_change_password && <Badge variant="secondary">Wajib ganti sandi</Badge>}
    </span> },
    { id: 'created_at', header: 'Dibuat', sortable: true, cell: (u) => <span className="text-muted-foreground">{date.format(new Date(u.created_at))}</span> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Pengguna</h1><p className="text-sm text-muted-foreground">Buat akun dengan kata sandi sementara, ubah peran, nonaktifkan, atau hapus.</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })}><Plus />Tambah pengguna</Button>
    </div>

 
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {TILES.map(({ key, label }) => <Card key={key}><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-3xl tabular-nums">{stats ? stats[key] : <Skeleton className="h-9 w-16" />}</CardTitle></CardHeader></Card>)}
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(u) => u.id} searchPlaceholder="Cari username…" empty="Belum ada pengguna."
      actions={(u) => {
        const self = u.id === me.id
        return <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${u.username}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{u.username}{self && ' (Anda)'}</DropdownMenuLabel>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={self}><Shield />Ubah peran</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={u.role} onValueChange={(role) => { if (role !== u.role) void change(u, { role: role as AuthRole }, `Peran ${u.username} diubah ke ${role === 'admin' ? 'Admin' : 'Member'}.`) }}>
                  <DropdownMenuRadioItem value="member">Member</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="admin">Admin</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'password', user: u })}><KeyRound />Reset kata sandi</DropdownMenuItem>
            <DropdownMenuSeparator />
            {u.active
              ? <DropdownMenuItem disabled={self} onSelect={() => setDialog({ kind: 'deactivate', user: u })}><UserX />Nonaktifkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(u, { active: true }, `${u.username} diaktifkan kembali.`)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" disabled={self} onSelect={() => setDialog({ kind: 'delete', user: u })}><Trash2 />Hapus</DropdownMenuItem>
            {self && <p className="px-2 py-1.5 text-xs text-muted-foreground">Peran, nonaktifkan, dan hapus tidak berlaku untuk akun sendiri.</p>}
          </DropdownMenuContent>
        </DropdownMenu>
      }} />

    {dialog?.kind === 'create' && <CreateUserDialog onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'password' && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message, dialog.user)} />}
    {dialog?.kind === 'delete' && <DeleteUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    <AlertDialog open={dialog?.kind === 'deactivate'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nonaktifkan {dialog?.kind === 'deactivate' && dialog.user.username}?</AlertDialogTitle>
          <AlertDialogDescription>Pengguna ini langsung keluar dari semua sesi dan tidak bisa masuk lagi sampai diaktifkan kembali. Catatan terbitnya tidak lagi tampil di situs publik.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (dialog?.kind === 'deactivate') void change(dialog.user, { active: false }, `${dialog.user.username} dinonaktifkan.`) }}>Nonaktifkan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
