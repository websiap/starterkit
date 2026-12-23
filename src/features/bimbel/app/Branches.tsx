/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Building2, KeyRound, Pencil, Plus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { EmptyState, PageHeader } from '@/ui/page'
import { Skeleton } from '@/ui/components/skeleton'
import { date, request } from '@/ui/shared'
import type { BranchSummary, StaffMember } from '../contract'
import { Field } from './fields'
import { useMe } from './me'

const BRANCHES = '/api/bimbel/branches'
const STAFF = '/api/bimbel/staff'

function BranchDialog({ branch, onClose }: { branch?: BranchSummary; onClose: () => void }) {
  const [active, setActive] = useState(branch?.active ?? true)
  return (
    <FormDialog title={branch ? `Ubah ${branch.name}` : 'Cabang baru'} description="Kode dipakai di nomor tagihan dan kwitansi, dan tidak dapat diubah setelah ada salah satunya."
      submit={branch ? 'Simpan' : 'Buat cabang'} busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => {
        const body = { code: data.get('code'), name: data.get('name'), address: data.get('address'), ...(branch ? { active } : {}) }
        if (branch) await request(`${BRANCHES}/${branch.id}`, 'PUT', body); else await request(BRANCHES, 'POST', body)
        toast.success(branch ? 'Cabang disimpan.' : 'Cabang dibuat.')
        onClose()
      }}>
      <Field label="Kode" htmlFor="branch-code" hint="2–12 huruf besar atau angka, misalnya SBY.">
        <Input id="branch-code" name="code" required minLength={2} maxLength={12} pattern="[A-Za-z0-9]{2,12}" defaultValue={branch?.code} disabled={branch?.codeLocked} autoComplete="off" className="uppercase" />
      </Field>
      <Field label="Nama" htmlFor="branch-name"><Input id="branch-name" name="name" required maxLength={100} defaultValue={branch?.name} /></Field>
      <Field label="Alamat" htmlFor="branch-address"><Textarea id="branch-address" name="address" maxLength={300} defaultValue={branch?.address} rows={2} /></Field>
      {branch && <label className="flex items-center gap-3 text-sm"><Switch checked={active} onCheckedChange={setActive} />Cabang aktif <span className="text-muted-foreground">(cabang nonaktif tidak menerima siswa baru)</span></label>}
    </FormDialog>
  )
}

function StaffDialog({ branches, onClose }: { branches: BranchSummary[]; onClose: () => void }) {
  const [login, setLogin] = useState('')
  const [branchId, setBranchId] = useState(String(branches.find(branch => branch.active)?.id ?? ''))
  return (
    <FormDialog title="Admin cabang baru" description="Akun memakai kata sandi awal yang wajib diganti saat masuk pertama kali."
      submit="Buat akun" busyLabel="Membuat…" canSubmit={!!branchId} onClose={onClose}
      onSubmit={async (data) => {
        await request(STAFF, 'POST', { username: data.get('username'), password: data.get('password'), branchId: Number(branchId) })
        toast.success(`Akun ${data.get('username')} dibuat.`)
        onClose()
      }}>
      <Field label="Username" htmlFor="staff-username" hint="3–40 karakter: huruf kecil, angka, _ atau -.">
        <Input id="staff-username" name="username" required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" onChange={(event) => setLogin(event.target.value)} />
      </Field>
      <Field label="Cabang" htmlFor="staff-branch">
        <BranchSelect id="staff-branch" value={branchId} onChange={setBranchId} branches={branches.filter(branch => branch.active)} />
      </Field>
      <Field label="Kata sandi awal" htmlFor="staff-password"><NewPasswordField id="staff-password" name="password" required login={login} /></Field>
    </FormDialog>
  )
}

function BranchSelect({ id, value, onChange, branches }: { id: string; value: string; onChange: (value: string) => void; branches: { id: number; name: string }[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}><SelectValue placeholder="Pilih cabang" /></SelectTrigger>
      <SelectContent>{branches.map(branch => <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>)}</SelectContent>
    </Select>
  )
}

function MoveDialog({ member, branches, onClose }: { member: StaffMember; branches: BranchSummary[]; onClose: () => void }) {
  const [branchId, setBranchId] = useState(String(member.branchId))
  return (
    <FormDialog title={`Pindahkan ${member.username}`} description="Admin cabang hanya punya satu cabang. Setelah pindah, ia melihat data cabang barunya saja."
      submit="Pindahkan" busyLabel="Memindahkan…" canSubmit={Number(branchId) !== member.branchId} onClose={onClose}
      onSubmit={async () => { await request(`${STAFF}/${member.userId}`, 'PATCH', { branchId: Number(branchId) }); toast.success('Admin cabang dipindah.'); onClose() }}>
      <Field label="Cabang tujuan" htmlFor="move-branch">
        <BranchSelect id="move-branch" value={branchId} onChange={setBranchId} branches={branches.filter(branch => branch.active || branch.id === member.branchId)} />
      </Field>
    </FormDialog>
  )
}

export default function Branches() {
  const { me, loading } = useMe()
  const branches = useQuery<{ items: BranchSummary[] }>({ queryKey: [BRANCHES], enabled: me?.role === 'pusat' })
  const staff = useQuery<{ items: StaffMember[] }>({ queryKey: [STAFF], enabled: me?.role === 'pusat' })
  const [dialog, setDialog] = useState<'branch' | 'staff' | { branch: BranchSummary } | { move: StaffMember } | null>(null)
  const close = () => setDialog(null)

  if (loading) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'pusat') return <EmptyState icon={KeyRound} title="Hanya untuk Admin Pusat" description="Halaman ini mengatur cabang dan akun admin cabang." />
  const items = branches.data?.items ?? []

  return (
    <div className="space-y-6">
      <PageHeader title="Cabang" description="Lokasi bimbel dan admin yang mengelolanya." />
      <Tabs defaultValue="branches">
        <TabsList>
          <TabsTrigger value="branches">Cabang</TabsTrigger>
          <TabsTrigger value="staff">Admin cabang</TabsTrigger>
        </TabsList>

        <TabsContent value="branches" className="space-y-4">
          <div className="flex justify-end"><Button onClick={() => setDialog('branch')}><Plus />Cabang baru</Button></div>
          {branches.isLoading ? <Skeleton className="h-32 w-full" /> : items.length === 0 ? (
            <EmptyState icon={Building2} title="Belum ada cabang" description="Buat cabang pertama. Siswa, guru, dan kas dicatat per cabang." action={<Button onClick={() => setDialog('branch')}><Plus />Cabang baru</Button>} />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead>Kode</TableHead><TableHead>Nama</TableHead><TableHead className="text-right">Siswa aktif</TableHead><TableHead className="text-right">Guru</TableHead><TableHead className="text-right">Admin</TableHead><TableHead>Status</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
                <TableBody>
                  {items.map(branch => (
                    <TableRow key={branch.id}>
                      <TableCell className="font-mono">{branch.code}</TableCell>
                      <TableCell><div className="font-medium">{branch.name}</div>{branch.address && <div className="text-xs text-muted-foreground">{branch.address}</div>}</TableCell>
                      <TableCell className="text-right">{branch.students}</TableCell>
                      <TableCell className="text-right">{branch.teachers}</TableCell>
                      <TableCell className="text-right">{branch.staff}</TableCell>
                      <TableCell><Badge variant={branch.active ? 'default' : 'secondary'}>{branch.active ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
                      <TableCell><Button variant="ghost" size="icon" aria-label={`Ubah ${branch.name}`} onClick={() => setDialog({ branch })}><Pencil /></Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="staff" className="space-y-4">
          <div className="flex justify-end"><Button onClick={() => setDialog('staff')} disabled={!items.some(branch => branch.active)}><UserPlus />Admin cabang baru</Button></div>
          {staff.isLoading ? <Skeleton className="h-32 w-full" /> : (staff.data?.items.length ?? 0) === 0 ? (
            <EmptyState icon={UserPlus} title="Belum ada admin cabang" description="Admin cabang mengelola siswa, guru, jadwal, tagihan, dan kas cabangnya." />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead>Username</TableHead><TableHead>Cabang</TableHead><TableHead>Dibuat</TableHead><TableHead>Status</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
                <TableBody>
                  {staff.data!.items.map(member => (
                    <TableRow key={member.userId}>
                      <TableCell className="font-medium">{member.username}</TableCell>
                      <TableCell>{member.branchName}</TableCell>
                      <TableCell className="text-muted-foreground">{date.format(new Date(member.createdAt))}</TableCell>
                      <TableCell><Badge variant={member.active ? 'default' : 'secondary'}>{member.active ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
                      <TableCell><Button variant="ghost" size="sm" onClick={() => setDialog({ move: member })}>Pindah</Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {dialog === 'branch' && <BranchDialog onClose={close} />}
      {typeof dialog === 'object' && dialog && 'branch' in dialog && <BranchDialog branch={dialog.branch} onClose={close} />}
      {dialog === 'staff' && <StaffDialog branches={items} onClose={close} />}
      {typeof dialog === 'object' && dialog && 'move' in dialog && <MoveDialog member={dialog.move} branches={items} onClose={close} />}
    </div>
  )
}
