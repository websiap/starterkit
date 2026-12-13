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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import { OUTLET_ROLES, ROLE_LABELS, type Member, type Outlet, type OutletRole } from '../contract'

const NONE = 'none'
const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.')

/** Reusable staff & access panel for both Pengaturan → Staf tab and the standalone company members page. */
export function MembersPanel({ companyId, hideHeading = false, showOutletsLink = false }: {
  companyId: number | string
  hideHeading?: boolean
  showOutletsLink?: boolean
}) {
  const base = `/api/resto/companies/${companyId}`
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
      toast.success(`Akses ${member.username} di ${outlet.code} disimpan.`)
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
    {members.data && outlets.data && <Table>
      <TableHeader><TableRow><TableHead>Staf</TableHead><TableHead>Status</TableHead><TableHead>Peran per outlet</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {members.data.members.map((m) => <TableRow key={m.userId}>
          <TableCell className="font-medium">{m.username}</TableCell>
          <TableCell><span className="flex flex-wrap gap-1.5">
            {m.admin && <Badge>Admin perusahaan</Badge>}
            <Badge variant={m.active ? 'outline' : 'destructive'}>{m.active ? 'Aktif' : 'Nonaktif'}</Badge>
          </span></TableCell>
          <TableCell>
            {m.admin ? <span className="text-sm text-muted-foreground">Semua outlet</span> : !outlets.data.outlets.length ? <span className="text-sm text-muted-foreground">Belum ada outlet.</span> :
              <ul className="grid gap-2">{outlets.data.outlets.map((o) => {
                const role = m.outlets.find((x) => x.outletId === o.id)?.role
                return <li key={o.id} className="flex items-center gap-2">
                  <Label htmlFor={`role-${m.userId}-${o.id}`} className="w-16 shrink-0 font-mono text-xs">{o.code}</Label>
                  <Select value={role ?? NONE} onValueChange={(value) => void setRole(m, o, value)}>
                    <SelectTrigger id={`role-${m.userId}-${o.id}`} className="w-40" aria-label={`Peran ${m.username} di ${o.name}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Tidak ada akses</SelectItem>
                      {OUTLET_ROLES.filter((r) => r !== 'kitchen' || r === role).map((r: OutletRole) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </li>
              })}</ul>}
          </TableCell>
          <TableCell className="text-right">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-10" aria-label={`Aksi untuk ${m.username}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>{m.username}</DropdownMenuLabel>
                {m.admin
                  ? <DropdownMenuItem onSelect={() => void change(m, { admin: false }, `${m.username} bukan admin perusahaan lagi.`)}><ShieldOff />Cabut admin perusahaan</DropdownMenuItem>
                  : <DropdownMenuItem onSelect={() => void change(m, { admin: true }, `${m.username} menjadi admin perusahaan.`)}><Shield />Jadikan admin perusahaan</DropdownMenuItem>}
                {m.active
                  ? <DropdownMenuItem onSelect={() => void change(m, { active: false }, `${m.username} dinonaktifkan.`)}><UserX />Nonaktifkan</DropdownMenuItem>
                  : <DropdownMenuItem onSelect={() => void change(m, { active: true }, `${m.username} diaktifkan kembali.`)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}

    {adding && <FormDialog title="Tambah staf" description="Isi username akun yang sudah ada, atau isi juga kata sandi sementara untuk membuat akun baru. Kata sandi akun yang sudah ada tidak pernah terlihat atau berubah."
      submit="Tambah staf" busyLabel="Menambah…" onClose={() => setAdding(false)}
      onSubmit={async (data) => {
        const password = String(data.get('password') ?? '')
        await request(`${base}/members`, 'POST', password ? { username: data.get('username'), password } : { username: data.get('username') })
        toast.success(`${data.get('username')} ditambahkan.`); setAdding(false)
      }}>
      <div className="grid gap-2">
        <Label htmlFor="member-username">Nama pengguna</Label>
        <Input id="member-username" name="username" required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="member-password">Kata sandi sementara (akun baru saja)</Label>
        <Input id="member-password" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" aria-describedby="member-password-help" />
        <p id="member-password-help" className="text-xs text-muted-foreground">Kosongkan bila akun sudah ada. Akun baru wajib menggantinya saat masuk pertama kali.</p>
      </div>
    </FormDialog>}
  </section>
}

export default function CompanyMembers() {
  const { companyId } = useParams()
  if (!companyId) return null
  return <div className="max-w-5xl"><MembersPanel companyId={companyId} showOutletsLink /></div>
}
