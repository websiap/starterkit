/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { MoreHorizontal, Plus, Shield, ShieldOff, Store, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { ACCOUNT_IDENTIFIER_PATTERN, OUTLET_ROLES, ROLE_LABELS, type Member, type Outlet, type OutletRole } from '../contract'
import { ResponsiveTable } from './MobileCards'

const NONE = 'none'
const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.')
const memberLabel = (m: Pick<Member, 'username' | 'displayName'>) => m.displayName || m.username

/** Reusable staff & access panel for both Pengaturan → Staf tab and the standalone company members page. */
export function MembersPanel({ companyId, hideHeading = false, showOutletsLink = false }: {
  companyId: number | string
  hideHeading?: boolean
  showOutletsLink?: boolean
}) {
  const base = `/api/resto/companies/${companyId}`
  const googleOnly = usePublicSettings()['auth.loginMode'] === 'google-only'
  const members = useQuery<{ members: Member[] }>({ queryKey: [`${base}/members`] })
  const outlets = useQuery<{ outlets: Outlet[] }>({ queryKey: [`${base}/outlets`] })
  const [adding, setAdding] = useState(false)

  async function change(member: Member, body: { admin?: boolean; active?: boolean }, message: string) {
    try { await request(`${base}/members/${member.userId}`, 'PUT', body); toast.success(message) } catch (error) { fail(error) }
  }
  async function setRole(member: Member, outlet: Outlet, value: string) {
    try {
      if (value === NONE) await request(`${base}/members/${member.userId}/outlets/${outlet.id}`, 'DELETE')
      else await request(`${base}/members/${member.userId}/outlets/${outlet.id}`, 'PUT', { role: value })
      toast.success(`Akses ${memberLabel(member)} di ${outlet.code} disimpan.`)
    } catch (error) { fail(error) }
  }

  const error = members.error ?? outlets.error
  return <section className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        {!hideHeading && <h1 className="text-2xl font-semibold tracking-tight">Staf & akses</h1>}
        <p className="text-sm text-muted-foreground">Admin perusahaan mengakses semua outlet. Staf lain memegang satu peran per outlet.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {showOutletsLink && <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/outlets`}><Store />Outlet</Link></Button>}
        <Button onClick={() => setAdding(true)} disabled={!members.data}><Plus />Tambah staf</Button>
      </div>
    </div>
    {(members.isPending || outlets.isPending) && !error && <Skeleton className="h-40 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {members.data && outlets.data && (() => {
      const outletList = outlets.data.outlets
      const renderStatus = (m: Member) => <span className="flex flex-wrap gap-1.5">
        {m.admin && <Badge>Admin perusahaan</Badge>}
        <Badge variant={m.active ? 'outline' : 'destructive'}>{m.active ? 'Aktif' : 'Nonaktif'}</Badge>
      </span>
      const renderRoles = (m: Member) => m.admin ? <span className="text-sm text-muted-foreground">Semua outlet</span> : !outletList.length ? <span className="text-sm text-muted-foreground">Belum ada outlet.</span> :
        <ul className="grid gap-2">{outletList.map((o) => {
          const role = m.outlets.find((x) => x.outletId === o.id)?.role
          return <li key={o.id} className="flex min-w-0 items-center gap-2">
            <Label htmlFor={`role-${m.userId}-${o.id}`} className="w-14 shrink-0 font-mono text-xs">{o.code}</Label>
            <Select value={role ?? NONE} onValueChange={(value) => void setRole(m, o, value)}>
              <SelectTrigger id={`role-${m.userId}-${o.id}`} className="w-full min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label={`Peran ${memberLabel(m)} di ${o.name}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Tidak ada akses</SelectItem>
                {OUTLET_ROLES.filter((r) => r !== 'kitchen' || r === role).map((r: OutletRole) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </li>
        })}</ul>
      return <ResponsiveTable
        rows={members.data.members}
        rowKey={(m) => m.userId}
        empty="Belum ada staf."
        cardTitle={(m) => <div className="font-medium">{memberLabel(m)}</div>}
        cardSubtitle={(m) => m.displayName ? <div className="text-xs text-muted-foreground">{m.username}</div> : null}
        cardFields={[
          { id: 'status', label: 'Status', cell: renderStatus },
          { id: 'roles', label: 'Peran per outlet', stacked: true, cell: renderRoles },
        ]}
        columns={[
          {
            id: 'staff', header: 'Staf', cellClassName: 'font-medium',
            cell: (m) => <><div>{memberLabel(m)}</div>{m.displayName && <div className="text-xs font-normal text-muted-foreground">{m.username}</div>}</>,
          },
          { id: 'status', header: 'Status', cell: renderStatus },
          { id: 'roles', header: 'Peran per outlet', cell: renderRoles },
        ]}
        actions={(m) => <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-10" aria-label={`Aksi untuk ${memberLabel(m)}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{m.displayName ? `${m.displayName} (${m.username})` : m.username}</DropdownMenuLabel>
            {m.admin
              ? <DropdownMenuItem onSelect={() => void change(m, { admin: false }, `${memberLabel(m)} bukan admin perusahaan lagi.`)}><ShieldOff />Cabut admin perusahaan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(m, { admin: true }, `${memberLabel(m)} menjadi admin perusahaan.`)}><Shield />Jadikan admin perusahaan</DropdownMenuItem>}
            {m.active
              ? <DropdownMenuItem onSelect={() => void change(m, { active: false }, `${memberLabel(m)} dinonaktifkan.`)}><UserX />Nonaktifkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(m, { active: true }, `${memberLabel(m)} diaktifkan kembali.`)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      />
    })()}

    {adding && <FormDialog title="Tambah staf"
      description={googleOnly
        ? 'Masukkan email Google atau username akun yang sudah ada. Pada mode login Google-only, akun baru tidak memakai kata sandi: admin aplikasi menambahkan email Google orang tersebut di halaman Pengguna terlebih dahulu, lalu masukkan email itu di sini.'
        : 'Isi username atau email akun yang sudah ada, atau isi username dan kata sandi sementara untuk membuat akun baru. Kata sandi akun yang sudah ada tidak pernah terlihat atau berubah.'}
      submit="Tambah staf" busyLabel="Menambah…" onClose={() => setAdding(false)}
      onSubmit={async (data) => {
        const username = String(data.get('username') ?? '').trim()
        const password = googleOnly ? '' : String(data.get('password') ?? '')
        const { member } = await request<{ member: Member }>(`${base}/members`, 'POST', password ? { username, password } : { username })
        toast.success(`${memberLabel(member)} ditambahkan.`); setAdding(false)
      }}>
      <div className="grid gap-2">
        <Label htmlFor="member-username">Username atau email</Label>
        <Input id="member-username" name="username" required minLength={3} maxLength={254} pattern={ACCOUNT_IDENTIFIER_PATTERN} autoComplete="off" aria-describedby="member-username-help" />
        <p id="member-username-help" className="text-xs text-muted-foreground">{googleOnly
          ? 'Gunakan email akun yang terverifikasi, email Google yang masih menunggu masuk pertama kali, atau username akun yang sudah ada. Jika email tidak ditemukan, gunakan username dari halaman Pengguna.'
          : 'Gunakan email atau username untuk akun yang sudah ada. Untuk membuat akun baru, gunakan username (3–40 karakter: huruf kecil, angka, _ atau -). Jika email tidak ditemukan, gunakan username dari halaman Pengguna.'}</p>
      </div>
      {!googleOnly && <div className="grid gap-2">
        <Label htmlFor="member-password">Kata sandi sementara (akun baru saja)</Label>
        <Input id="member-password" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" aria-describedby="member-password-help" />
        <p id="member-password-help" className="text-xs text-muted-foreground">Kosongkan bila akun sudah ada. Akun baru wajib menggantinya saat masuk pertama kali.</p>
      </div>}
    </FormDialog>}
  </section>
}

export default function CompanyMembers() {
  const { companyId } = useParams()
  if (!companyId) return null
  return <div className="max-w-5xl"><MembersPanel companyId={companyId} showOutletsLink /></div>
}
