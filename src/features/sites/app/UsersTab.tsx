/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus, Search, Trash2, UserCog } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { manageSupported, SITE_MESSAGES, USERS_PER_PAGE, type Site, type Snapshot, type UserChange, type WpRole, type WpUser, type WpUsers } from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { RowActions } from '@/ui/RowActions'
import { date, request } from '@/ui/shared'
import { selectClass } from './format'
import { OldConnector } from './OldConnector'
import { useDebounced } from './useDebounced'

// SPEC section 10: the site page's Pengguna tab, the site's WordPress users. They are read from the site while the tab is open and
// never kept in the dashboard; each change is a call the person waits for. The site refuses to delete or demote its last administrator.

/** How long a page of users stays fresh: a change made here refetches it at once; one made in WP Admin shows at the next visit. */
const FRESH_MS = 30_000

/** A role's name as the site words it; a key the site has no name for stays as it is. */
const roleName = (roles: WpRole[], key: string) => roles.find(role => role.key === key)?.name ?? key
/** The role a new or changed user starts from: WordPress's own default for new users, when the site has it. */
const defaultRole = (roles: WpRole[]) => roles.find(role => role.key === 'subscriber')?.key ?? roles[0]?.key ?? ''

type Open = { kind: 'add' } | { kind: 'role' | 'delete'; user: WpUser }

export function UsersTab({ site, snapshot }: { site: Site; snapshot: Snapshot | null }) {
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<Open | null>(null)
  const search = useDebounced(text.trim(), 400)
  const ready = !!snapshot && manageSupported(snapshot) && site.status === 'connected'
  const query = new URLSearchParams({ page: String(page), per_page: String(USERS_PER_PAGE) })
  if (search) query.set('search', search)
  if (role) query.set('role', role)
  const { data, error, isFetching, isPlaceholderData, refetch } = useQuery<WpUsers>({
    queryKey: [`/api/sites/${site.id}/users?${query}`], enabled: ready, staleTime: FRESH_MS, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
  })
  const roles = data?.roles ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / USERS_PER_PAGE)) : 1
  // The last page empties when its users are deleted: go back to the one that still has some.
  useEffect(() => { if (data && !isPlaceholderData && page > pages) setPage(pages) }, [data, isPlaceholderData, page, pages])

  if (!snapshot) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Belum pernah disinkronkan.</p>
  if (!manageSupported(snapshot)) return <OldConnector site={site} snapshot={snapshot} what="mengelola pengguna WordPress" />
  if (!ready) return <p className="text-sm text-muted-foreground">Daftar pengguna diambil langsung dari situs, jadi situs harus terhubung dan tidak dijeda.</p>

  function listing() {
    if (error && !data) {
      return <div className="space-y-3 rounded-xl border bg-card p-6 text-center text-sm">
        <p className="text-muted-foreground">{error.message}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
      </div>
    }
    if (!data) return <div className="space-y-2 rounded-xl border bg-card p-3">{[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-14 w-full" />)}</div>
    if (!data.users.length) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{search || role ? 'Tidak ada pengguna yang cocok.' : 'Tidak ada pengguna.'}</p>
    return <div className={`divide-y rounded-xl border bg-card ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isFetching}>
      {data.users.map(user => {
        const detail = [user.name !== user.login && user.login, user.email].filter(Boolean).join(' · ')
        const since = user.registered && date.format(new Date(user.registered))
        // The menu stays at the top right of the row; the roles sit beside the details, or under them on a narrow screen.
        return <div key={user.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
          <div className="col-start-1 row-start-1 min-w-0">
            <div className="break-words font-medium">{user.name || user.login}</div>
            {detail && <div className="break-all text-xs text-muted-foreground">{detail}</div>}
            <div className="text-xs text-muted-foreground">{[since && `Terdaftar ${since}`, `${user.posts} konten`].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="col-start-1 row-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-2 sm:row-start-1">
            {user.roles.length
              ? user.roles.map(key => <Badge key={key} variant={key === 'administrator' ? 'default' : 'secondary'}>{roleName(roles, key)}</Badge>)
              : <Badge variant="outline">Tanpa peran</Badge>}
          </div>
          <div className="col-start-2 row-start-1 sm:col-start-3">
            <RowActions label={`Aksi untuk ${user.login}`}
              actions={[{ label: 'Ubah peran', icon: UserCog, onSelect: () => setOpen({ kind: 'role', user }) }]}
              danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setOpen({ kind: 'delete', user }) }]} />
          </div>
        </div>
      })}
    </div>
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={text} maxLength={60} className="pl-9" placeholder="Cari login, nama, atau email…" aria-label="Cari pengguna" autoComplete="off"
          onChange={(event) => { setText(event.target.value); setPage(1) }} />
      </div>
      <select className={selectClass} aria-label="Filter peran" value={role} onChange={(event) => { setRole(event.target.value); setPage(1) }}>
        <option value="">Semua peran</option>
        {roles.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
      </select>
      <Button disabled={!roles.length} onClick={() => setOpen({ kind: 'add' })}><Plus />Tambah pengguna</Button>
    </div>

    {error && data && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {listing()}
    {data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{data.total} pengguna{pages > 1 && ` · halaman ${page} dari ${pages}`}</span>
      {pages > 1 && <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1 || isFetching} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
        <Button size="sm" variant="outline" disabled={page >= pages || isFetching} onClick={() => setPage(page + 1)}>Berikutnya</Button>
      </div>}
    </div>}

    {open?.kind === 'add' && <AddUserDialog site={site} roles={roles} onClose={() => setOpen(null)} />}
    {open?.kind === 'role' && <RoleDialog site={site} user={open.user} roles={roles} onClose={() => setOpen(null)} />}
    {open?.kind === 'delete' && <DeleteDialog site={site} user={open.user} onClose={() => setOpen(null)} />}
  </div>
}

function RoleSelect({ id, roles, value, onChange }: { id: string; roles: WpRole[]; value: string; onChange: (role: string) => void }) {
  return <select id={id} className={`${selectClass} w-full`} value={value} onChange={(event) => onChange(event.target.value)}>
    {roles.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
  </select>
}

/** WordPress emails the new user a link to choose their own password: it is never seen here. When no email left the site, the person is told. */
function AddUserDialog({ site, roles, onClose }: { site: Site; roles: WpRole[]; onClose: () => void }) {
  const [role, setRole] = useState(defaultRole(roles))
  return <FormDialog title="Tambah pengguna" submit="Tambah" busyLabel="Menambah…" canSubmit={!!role} onClose={onClose}
    description={`Pengguna dibuat di ${site.name}. WordPress mengirim email berisi tautan agar pengguna memilih kata sandinya sendiri; Jagawp tidak melihat kata sandi.`}
    onSubmit={async (data) => {
      const result = await request<UserChange>(`/api/sites/${site.id}/users`, 'POST',
        { login: String(data.get('login') ?? '').trim(), email: String(data.get('email') ?? '').trim(), role })
      if (result.mailed) toast.success(`Pengguna ${result.login} ditambahkan. Email untuk memilih kata sandi sudah dikirim.`)
      else toast.warning(`Pengguna ${result.login} ditambahkan, tetapi email untuk memilih kata sandi tidak terkirim. Minta pengguna memakai “Lupa kata sandi” di halaman login situs.`, { duration: 15_000 })
      onClose()
    }}>
    <div className="grid gap-2">
      <Label htmlFor="new-wp-login">Nama pengguna</Label>
      <Input id="new-wp-login" name="login" required maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="new-wp-email">Email</Label>
      <Input id="new-wp-email" name="email" type="email" required maxLength={100} autoComplete="off" />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="new-wp-role">Peran</Label>
      <RoleSelect id="new-wp-role" roles={roles} value={role} onChange={setRole} />
    </div>
  </FormDialog>
}

/** A user has one role after this, whatever they had; the site refuses when it would leave no administrator. */
function RoleDialog({ site, user, roles, onClose }: { site: Site; user: WpUser; roles: WpRole[]; onClose: () => void }) {
  const [role, setRole] = useState(user.roles[0] ?? defaultRole(roles))
  const unchanged = user.roles.length === 1 && user.roles[0] === role
  return <FormDialog title={`Ubah peran ${user.login}`} submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!role && !unchanged} onClose={onClose}
    description={`Peran menentukan apa yang boleh dilakukan pengguna di ${site.name}.`}
    onSubmit={async () => {
      await request<UserChange>(`/api/sites/${site.id}/users/${user.id}`, 'PUT', { role })
      toast.success(`Peran ${user.login} diubah menjadi ${roleName(roles, role)}.`)
      onClose()
    }}>
    <div className="grid gap-2">
      <Label htmlFor="wp-user-role">Peran</Label>
      <RoleSelect id="wp-user-role" roles={roles} value={role} onChange={setRole} />
      {user.roles.length > 1 && <p className="text-xs text-muted-foreground">
        Pengguna ini punya beberapa peran ({user.roles.map(key => roleName(roles, key)).join(', ')}). Peran yang dipilih menggantikan semuanya.
      </p>}
      {user.login === site.login_user && <p className="text-xs text-warning">Pengguna ini dipakai untuk WP Admin. Bila bukan administrator lagi, pilih pengguna lain di tab Ringkasan.</p>}
    </div>
  </FormDialog>
}

/** The posts of a deleted user go to another administrator (the one WP Admin signs in as, when it is one), so none are lost. */
function DeleteDialog({ site, user, onClose }: { site: Site; user: WpUser; onClose: () => void }) {
  const { data, error } = useQuery<WpUsers>({ queryKey: [`/api/sites/${site.id}/users?role=administrator&per_page=100`], staleTime: 0, refetchOnWindowFocus: false })
  const candidates = data?.users.filter(other => other.id !== user.id) ?? []
  const [chosen, setChosen] = useState('')
  const target = chosen || String((candidates.find(other => other.login === site.login_user) ?? candidates[0])?.id ?? '')
  return <FormDialog title={`Hapus ${user.login}?`} destructive submit="Hapus pengguna" busyLabel="Menghapus…" canSubmit={!!target} onClose={onClose}
    description={`${user.name || user.login} dihapus dari ${site.name}. Tindakan ini tidak bisa dibatalkan.`}
    onSubmit={async () => {
      const result = await request<UserChange>(`/api/sites/${site.id}/users/${user.id}?reassign=${target}`, 'DELETE')
      toast.success(`Pengguna ${user.login} dihapus.${result.reassigned_to ? ` Konten dipindahkan ke ${result.reassigned_to}.` : ''}`)
      onClose()
    }}>
    <div className="grid gap-2">
      <Label htmlFor="wp-user-reassign">Pindahkan konten ke</Label>
      {error ? <p role="alert" className="text-sm text-destructive">{error.message}</p>
        : !data ? <Skeleton className="h-9 w-full" />
          : candidates.length ? <select id="wp-user-reassign" className={`${selectClass} w-full`} value={target} onChange={(event) => setChosen(event.target.value)}>
            {candidates.map(other => <option key={other.id} value={other.id}>{other.name && other.name !== other.login ? `${other.name} (${other.login})` : other.login}</option>)}
          </select>
            : <p role="alert" className="text-sm text-destructive">{SITE_MESSAGES.lastAdmin} Tambahkan administrator lain dulu.</p>}
      <p className="text-xs text-muted-foreground">
        {user.posts ? `Pengguna ini punya ${user.posts} konten.` : 'Pengguna ini belum punya konten.'} Konten dan tautannya dipindahkan ke pengguna di atas, tidak dihapus.
      </p>
      {user.login === site.login_user && <p className="text-xs text-warning">Pengguna ini dipakai untuk WP Admin. Setelah dihapus, pilih pengguna lain di tab Ringkasan.</p>}
    </div>
  </FormDialog>
}
