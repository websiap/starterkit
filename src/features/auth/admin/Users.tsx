/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { KeyRound, MoreHorizontal, Pencil, Plus, Shield, Trash2, UserCheck, Users as UsersIcon, UserX } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState } from '@/ui/page'
import { StatusBadge, type StatusMap } from '@/ui/StatusBadge'
import { date, request, type Workspace } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { navLabel, pinOf, roleLabel, roleTitle, secretWord } from '@/app.config'
import { SIGNUP_CAN_OPEN } from './NewGoogleMembers'
import { useConfirmsAdminChanges } from './OwnPassword'
import { CreateUserDialog, DeleteUserDialog, MakeAdminDialog, RenameUserDialog, ResetPasswordDialog } from './UserDialogs'
import { t } from '@/locale'

const FACETS: Facet[] = [
  { id: 'role', title: t('Peran'), options: [{ value: 'admin', label: roleTitle('admin') }, { value: 'member', label: roleTitle('member') }] },
  { id: 'status', title: t('Status'), options: [{ value: 'active', label: t('Aktif') }, { value: 'inactive', label: t('Nonaktif') }] },
]
const USER_STATUS_MAP: StatusMap<'active' | 'inactive'> = {
  active: { label: t('Aktif'), tone: 'success' },
  inactive: { label: t('Nonaktif'), tone: 'destructive' },
}
const FACET_IDS = FACETS.map((facet) => facet.id)

type Dialog = { kind: 'create' } | { kind: 'name' | 'password' | 'make-admin' | 'deactivate' | 'delete'; user: AuthUser } | { kind: 'role'; user: AuthUser; role: AuthRole }

export default function Users() {
  const { user: me } = useOutletContext<Workspace>()
  const settings = getPublicSettings()
  const googleOnly = settings['auth.loginMode'] === 'google-only'
  const confirms = useConfirmsAdminChanges()
  const table = useDataTable<AuthUser>({ endpoint: '/api/admin/users', facets: FACET_IDS, defaultSort: '-created_at' })
  const [dialog, setDialog] = useState<Dialog | null>(null)

  if (me.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>{t('Hanya {admin} yang dapat mengelola pengguna.', { admin: roleLabel('admin') })}</AlertDescription></Alert>

  /** Role and active changes made from the row menu; failures show as a toast. */
  async function change(user: AuthUser, body: { role?: AuthRole; active?: boolean }, message: string) {
    try { await request(`/api/admin/users/${user.id}`, 'PUT', body); toast.success(message) }
    catch (error) { toast.error(error instanceof Error ? error.message : t('Gagal menyimpan perubahan.')) }
  }
  /** With member PINs the other role signs in with the other kind, so the dialog asks for a new one (an account without a password has none to replace). */
  function changeRole(user: AuthUser, role: AuthRole) {
    if (pinOf('member') && user.has_password !== false) setDialog({ kind: 'role', user, role })
    else if (role === 'admin' && confirms) setDialog({ kind: 'make-admin', user })
    else void change(user, { role }, t('Peran {username} diubah ke {role}.', { username: user.username, role: roleTitle(role) }))
  }
  function done(message: string, target?: AuthUser) {
    toast.success(message); setDialog(null)
    // Resetting your own password ends your own session.
    if (target?.id === me.id) window.location.assign('/login')
  }

  const columns: Column<AuthUser>[] = [
    { id: 'username', header: t('Pengguna'), sortable: true, cell: (u) => <div className="min-w-0 leading-tight"><div className="flex items-center gap-2 font-medium"><span className="break-words">{u.display_name || u.username}</span>{u.id === me.id && <Badge variant="outline">{t('Anda')}</Badge>}</div>{u.email && <p className="break-words text-sm text-muted-foreground">{u.email}</p>}</div> },
    { id: 'role', header: t('Peran'), sortable: true, cell: (u) => <Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>{roleTitle(u.role)}</Badge> },
    { id: 'status', header: t('Status'), sortable: true, cell: (u) => <span className="flex flex-wrap items-center gap-1.5">
      <StatusBadge status={u.active ? 'active' : 'inactive'} map={USER_STATUS_MAP} />
      {u.google_waiting && <Badge variant="secondary">{t('Menunggu login Google pertama')}</Badge>}
      {u.must_change_password && <Badge variant="secondary">{pinOf(u.role) ? t('Wajib ganti PIN') : t('Wajib ganti sandi')}</Badge>}
    </span> },
    { id: 'created_at', header: t('Dibuat'), sortable: true, cell: (u) => <span className="text-muted-foreground">{date.format(new Date(u.created_at))}</span> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">{t('Pengguna')}</h1><p className="text-sm text-muted-foreground">{googleOnly ? t('{Member} masuk dengan akun Google. Tambahkan orang baru dengan email Google-nya. Hanya {admin} yang memakai kata sandi.', { Member: roleTitle('member'), admin: roleLabel('admin') }) : t('Buat akun dengan {secret} sementara, ubah peran, nonaktifkan, atau hapus.', { secret: pinOf('member') ? t('PIN atau kata sandi') : t('kata sandi') })}</p>
        {googleOnly && (settings['auth.publicSignup']
          ? <p className="text-sm text-muted-foreground">{t('Pendaftaran publik sedang terbuka: siapa pun yang masuk dengan Google langsung menjadi {member} dan melihat semua yang bisa dilihat {member}.', { member: roleLabel('member') })}</p>
          : SIGNUP_CAN_OPEN && <p className="text-sm text-muted-foreground">{t('Untuk menerima siapa saja, aktifkan Pendaftaran publik di {settings}. Siapa pun yang masuk dengan Google lalu langsung menjadi {member} dan melihat semua yang bisa dilihat {member}.', { settings: navLabel('/admin/settings', t('Pengaturan')), member: roleLabel('member') })}</p>)}</div>
      <Button onClick={() => setDialog({ kind: 'create' })}><Plus />{t('Tambah pengguna')}</Button>
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} mobileCards rowKey={(u) => u.id} searchPlaceholder={t('Cari nama, email, atau username…')} empty={t('Belum ada pengguna.')}
      emptyState={<EmptyState icon={UsersIcon} title={t('Belum ada pengguna.')} action={<Button onClick={() => setDialog({ kind: 'create' })}><Plus />{t('Tambah pengguna')}</Button>} />}
      actions={(u) => {
        const self = u.id === me.id
        return <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={t('Aksi untuk {name}', { name: u.display_name || u.username })}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{u.display_name || u.username}{self && ` (${t('Anda')})`}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'name', user: u })}><Pencil />{t('Ubah nama')}</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={self || u.google_waiting}><Shield />{t('Ubah peran')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={u.role} onValueChange={(role) => { if (role !== u.role) changeRole(u, role as AuthRole) }}>
                  <DropdownMenuRadioItem value="member">{roleTitle('member')}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="admin">{roleTitle('admin')}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {(!googleOnly || u.role === 'admin') && <DropdownMenuItem onSelect={() => setDialog({ kind: 'password', user: u })}><KeyRound />{t('Reset {word}', { word: secretWord(u.role) })}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            {u.active
              ? <DropdownMenuItem disabled={self} onSelect={() => setDialog({ kind: 'deactivate', user: u })}><UserX />{t('Nonaktifkan')}</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(u, { active: true }, t('{username} diaktifkan kembali.', { username: u.username }))}><UserCheck />{t('Aktifkan kembali')}</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" disabled={self} onSelect={() => setDialog({ kind: 'delete', user: u })}><Trash2 />{t('Hapus')}</DropdownMenuItem>
            {self && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t('Peran, nonaktifkan, dan hapus tidak berlaku untuk akun sendiri.')}</p>}
          </DropdownMenuContent>
        </DropdownMenu>
      }} />

    {dialog?.kind === 'create' && <CreateUserDialog googleOnly={googleOnly} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'password' && (!googleOnly || dialog.user.role === 'admin') && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message, dialog.user)} />}
    {dialog?.kind === 'name' && <RenameUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'role' && <ResetPasswordDialog user={dialog.user} newRole={dialog.role} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'make-admin' && <MakeAdminDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    {dialog?.kind === 'delete' && <DeleteUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(message) => done(message)} />}
    <AlertDialog open={dialog?.kind === 'deactivate'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Nonaktifkan {name}?', { name: dialog?.kind === 'deactivate' ? dialog.user.display_name || dialog.user.username : '' })}</AlertDialogTitle>
          <AlertDialogDescription>{dialog?.kind === 'deactivate' && dialog.user.email && <span className="mb-2 block break-words">{dialog.user.email}</span>}{t('Pengguna ini langsung keluar dari semua sesi dan tidak bisa masuk lagi sampai diaktifkan kembali. Datanya tetap tersimpan.')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Batal')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (dialog?.kind === 'deactivate') void change(dialog.user, { active: false }, t('{username} dinonaktifkan.', { username: dialog.user.username })) }}>{t('Nonaktifkan')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
