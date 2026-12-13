/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { KeyRound, MoreHorizontal, Pencil, Plus, Shield, Trash2, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { date, request, type Workspace } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { pinOf, secretWord } from '@/app.config'
import { CreateUserDialog, DeleteUserDialog, RenameUserDialog, ResetPasswordDialog } from './UserDialogs'

const FACETS: Facet[] = [
  { id: 'role', title: 'Peran', options: [{ value: 'admin', label: 'Admin' }, { value: 'member', label: 'Member' }] },
  { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

type Dialog = { kind: 'create' } | { kind: 'name' | 'password' | 'deactivate' | 'delete'; user: AuthUser } | { kind: 'role'; user: AuthUser; role: AuthRole }

export default function Users() {
  const { user: me } = useOutletContext<Workspace>()
  const googleOnly = getPublicSettings()['auth.loginMode'] === 'google-only'
  const table = useDataTable<AuthUser>({ endpoint: '/api/admin/users', facets: FACET_IDS, defaultSort: '-created_at' })
  const [dialog, setDialog] = useState<Dialog | null>(null)

  if (me.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>Hanya admin yang dapat mengelola pengguna.</AlertDescription></Alert>

  /** Role and active changes made from the row menu; failures show as a toast. */
  async function change(user: AuthUser, body: { role?: AuthRole; active?: boolean }, message: string) {
    try { await request(`/api/admin/users/${user.id}`, 'PUT', body); toast.success(message) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  /** With member PINs the other role signs in with the other kind, so the dialog asks for a new one (an account without a password has none to replace). */
  function changeRole(user: AuthUser, role: AuthRole) {
    if (pinOf('member') && user.has_password !== false) setDialog({ kind: 'role', user, role })
    else void change(user, { role }, `Peran ${user.username} diubah ke ${role === 'admin' ? 'Admin' : 'Member'}.`)
  }
  function done(message: string, target?: AuthUser) {
    toast.success(message); setDialog(null)
    // Resetting your own password ends your own session.
    if (target?.id === me.id) window.location.assign('/login')
  }

  const columns: Column<AuthUser>[] = [
    { id: 'username', header: 'Pengguna', sortable: true, cell: (u) => <div className="min-w-0 leading-tight"><div className="flex items-center gap-2 font-medium"><span className="break-words">{u.display_name || u.username}</span>{u.id === me.id && <Badge variant="outline">Anda</Badge>}</div>{u.email && <p className="break-words text-sm text-muted-foreground">{u.email}</p>}</div> },
    { id: 'role', header: 'Peran', sortable: true, cell: (u) => <Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>{u.role === 'admin' ? 'Admin' : 'Member'}</Badge> },
    { id: 'status', header: 'Status', sortable: true, cell: (u) => <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={u.active ? 'outline' : 'destructive'}>{u.active ? 'Aktif' : 'Nonaktif'}</Badge>
      {u.must_change_password && <Badge variant="secondary">Wajib ganti {pinOf(u.role) ? 'PIN' : 'sandi'}</Badge>}
    </span> },
    { id: 'created_at', header: 'Dibuat', sortable: true, cell: (u) => <span className="text-muted-foreground">{date.format(new Date(u.created_at))}</span> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Pengguna</h1><p className="text-sm text-muted-foreground">{googleOnly ? 'Member masuk melalui Google. Untuk menerima member baru, buka pendaftaran publik. Akun dengan kata sandi hanya tersedia untuk admin.' : `Buat akun dengan ${pinOf('member') ? 'PIN atau kata sandi' : 'kata sandi'} sementara, ubah peran, nonaktifkan, atau hapus.`}</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })}><Plus />{googleOnly ? 'Tambah admin' : 'Tambah pengguna'}</Button>
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(u) => u.id} searchPlaceholder="Cari nama, email, atau username…" empty="Belum ada pengguna."
      actions={(u) => {
        const self = u.id === me.id
        return <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${u.display_name || u.username}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{u.display_name || u.username}{self && ' (Anda)'}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'name', user: u })}><Pencil />Ubah nama</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={self}><Shield />Ubah peran</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={u.role} onValueChange={(role) => { if (role !== u.role) changeRole(u, role as AuthRole) }}>
                  <DropdownMenuRadioItem value="member">Member</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="admin">Admin</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {(!googleOnly || u.role === 'admin') && <DropdownMenuItem onSelect={() => setDialog({ kind: 'password', user: u })}><KeyRound />Reset {secretWord(u.role)}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            {u.active
              ? <DropdownMenuItem disabled={self} onSelect={() => setDialog({ kind: 'deactivate', user: u })}><UserX />Nonaktifkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(u, { active: true }, `${u.username} diaktifkan kembali.`)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" disabled={self} onSelect={() => setDialog({ kind: 'delete', user: u })}><Trash2 />Hapus</DropdownMenuItem>
            {self && <p className="px-2 py-1.5 text-xs text-muted-foreground">Peran, nonaktifkan, dan hapus tidak berlaku untuk akun sendiri.</p>}
          </DropdownMenuContent>
        </DropdownMenu>
      }} />

    {dialog?.kind === 'create' && <CreateUserDialog adminOnly={googleOnly} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'password' && (!googleOnly || dialog.user.role === 'admin') && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message, dialog.user)} />}
    {dialog?.kind === 'name' && <RenameUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'role' && <ResetPasswordDialog user={dialog.user} newRole={dialog.role} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'delete' && <DeleteUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    <AlertDialog open={dialog?.kind === 'deactivate'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nonaktifkan {dialog?.kind === 'deactivate' && (dialog.user.display_name || dialog.user.username)}?</AlertDialogTitle>
          <AlertDialogDescription>{dialog?.kind === 'deactivate' && dialog.user.email && <span className="mb-2 block break-words">{dialog.user.email}</span>}Pengguna ini langsung keluar dari semua sesi dan tidak bisa masuk lagi sampai diaktifkan kembali. Datanya tetap tersimpan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (dialog?.kind === 'deactivate') void change(dialog.user, { active: false }, `${dialog.user.username} dinonaktifkan.`) }}>Nonaktifkan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
