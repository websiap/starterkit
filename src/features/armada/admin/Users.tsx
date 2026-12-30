/** @jsxImportSource react */
// The starter's users page (features/auth/admin/Users.tsx) with the phone numbers in it, without what this project does
// not use (Google login, PINs, public signup). The dialogs and every write are the starter's.
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { KeyRound, MoreHorizontal, Pencil, Plus, Shield, Trash2, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { roleTitle } from '@/app.config'
import { useConfirmsAdminChanges } from '@/features/auth/admin/OwnPassword'
import { CreateUserDialog, DeleteUserDialog, MakeAdminDialog, RenameUserDialog, ResetPasswordDialog } from '@/features/auth/admin/UserDialogs'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { date, request, type Workspace } from '@/ui/shared'
import { phoneText } from '../phone'

const ROLES: AuthRole[] = ['member', 'admin']
const FACETS: Facet[] = [
  { id: 'role', title: 'Peran', options: ROLES.map((role) => ({ value: role, label: roleTitle(role) })) },
  { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

type Dialog = { kind: 'create' } | { kind: 'name' | 'password' | 'make-admin' | 'deactivate' | 'delete'; user: AuthUser }

const nameOf = (user: AuthUser) => user.display_name || phoneText(user.username)

export default function Users() {
  const { user: me } = useOutletContext<Workspace>()
  const confirms = useConfirmsAdminChanges()
  const table = useDataTable<AuthUser>({ endpoint: '/api/admin/armada/users', facets: FACET_IDS, defaultSort: '-created_at' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)

  /** Role and active changes made from the row menu; failures show as a toast. */
  async function change(user: AuthUser, body: { role?: AuthRole; active?: boolean }, message: string) {
    try { await request(`/api/admin/users/${user.id}`, 'PUT', body); toast.success(message) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  function changeRole(user: AuthUser, role: AuthRole) {
    if (role === 'admin' && confirms) setDialog({ kind: 'make-admin', user })
    else void change(user, { role }, `Peran ${nameOf(user)} diubah ke ${roleTitle(role)}.`)
  }
  function done(message: string, target?: AuthUser) {
    toast.success(message); close()
    // Resetting your own password ends your own session.
    if (target?.id === me.id) window.location.assign('/login')
  }

  const columns: Column<AuthUser>[] = [
    { id: 'username', header: 'Pengguna', sortable: true, cell: (user) => <div className="min-w-0 leading-tight">
      <div className="flex items-center gap-2 font-medium"><span className="break-words">{nameOf(user)}</span>{user.id === me.id && <Badge variant="outline">Anda</Badge>}</div>
      {user.display_name && <p className="text-sm text-muted-foreground tabular-nums">{phoneText(user.username)}</p>}
    </div> },
    { id: 'role', header: 'Peran', sortable: true, cell: (user) => <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>{roleTitle(user.role)}</Badge> },
    { id: 'status', header: 'Status', sortable: true, cell: (user) => <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={user.active ? 'outline' : 'destructive'}>{user.active ? 'Aktif' : 'Nonaktif'}</Badge>
      {user.must_change_password && <Badge variant="secondary">Wajib ganti sandi</Badge>}
    </span> },
    { id: 'created_at', header: 'Dibuat', sortable: true, cell: (user) => <span className="text-muted-foreground">{date.format(new Date(user.created_at))}</span> },
  ]

  return <div className="space-y-6">
    <PageHeader title="Pengguna" description="Buat akun dengan kata sandi sementara, ubah peran, nonaktifkan, atau hapus." actions={<Button onClick={() => setDialog({ kind: 'create' })}><Plus />Tambah pengguna</Button>} />

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(user) => user.id} searchPlaceholder="Cari nama atau nomor telepon…" empty="Belum ada pengguna."
      actions={(user) => {
        const self = user.id === me.id
        return <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${nameOf(user)}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{nameOf(user)}{self && ' (Anda)'}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'name', user })}><Pencil />Ubah nama</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={self}><Shield />Ubah peran</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={user.role} onValueChange={(role) => { if (role !== user.role) changeRole(user, role as AuthRole) }}>
                  {ROLES.map((role) => <DropdownMenuRadioItem key={role} value={role}>{roleTitle(role)}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'password', user })}><KeyRound />Reset kata sandi</DropdownMenuItem>
            <DropdownMenuSeparator />
            {user.active
              ? <DropdownMenuItem disabled={self} onSelect={() => setDialog({ kind: 'deactivate', user })}><UserX />Nonaktifkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(user, { active: true }, `${nameOf(user)} diaktifkan kembali.`)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" disabled={self} onSelect={() => setDialog({ kind: 'delete', user })}><Trash2 />Hapus</DropdownMenuItem>
            {self && <p className="px-2 py-1.5 text-xs text-muted-foreground">Peran, nonaktifkan, dan hapus tidak berlaku untuk akun sendiri.</p>}
          </DropdownMenuContent>
        </DropdownMenu>
      }} />

    {dialog?.kind === 'create' && <CreateUserDialog onClose={close} onDone={(message) => done(message)} />}
    {dialog?.kind === 'password' && <ResetPasswordDialog user={dialog.user} onClose={close} onDone={(message) => done(message, dialog.user)} />}
    {dialog?.kind === 'name' && <RenameUserDialog user={dialog.user} onClose={close} onDone={(message) => done(message)} />}
    {dialog?.kind === 'make-admin' && <MakeAdminDialog user={dialog.user} onClose={close} onDone={(message) => done(message)} />}
    {dialog?.kind === 'delete' && <DeleteUserDialog user={dialog.user} onClose={close} onDone={(message) => done(message)} />}
    <AlertDialog open={dialog?.kind === 'deactivate'} onOpenChange={(open) => { if (!open) close() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nonaktifkan {dialog?.kind === 'deactivate' && nameOf(dialog.user)}?</AlertDialogTitle>
          <AlertDialogDescription>Pengguna ini langsung keluar dari semua sesi dan tidak bisa masuk lagi sampai diaktifkan kembali. Datanya tetap tersimpan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (dialog?.kind === 'deactivate') void change(dialog.user, { active: false }, `${nameOf(dialog.user)} dinonaktifkan.`) }}>Nonaktifkan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
