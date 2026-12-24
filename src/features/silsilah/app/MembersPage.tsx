/** @jsxImportSource react */
import { useState } from 'react'
import { Copy } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Button } from '@/ui/components/button'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PageHeader } from '@/ui/page'
import { Skeleton } from '@/ui/components/skeleton'
import { Checkbox } from '@/ui/components/checkbox'
import { RequestError, request } from '@/ui/shared'
import type { AccessInfo, AccessRow, Share } from '../contract'
import { Field, selectClass } from './edit/common'
import { createTranslator } from '../shared/i18n'
import { ACCESS_URL, useTree } from './api'
import { FocusPersonPicker } from './tree/FocusPersonPicker'

const t = createTranslator('id')

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

/** Links that let anyone read names without an account, until they expire or are cancelled. */
function SharesCard() {
  const shares = useQuery({ queryKey: ['/api/silsilah/shares'], queryFn: () => request<{ shares: Share[] }>('/api/silsilah/shares') })
  const [label, setLabel] = useState('')
  const [days, setDays] = useState('7')
  const [fresh, setFresh] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [showLiving, setShowLiving] = useState(false)

  async function create() {
    setBusy(true)
    try {
      const result = await request<{ path: string }>('/api/silsilah/shares', 'POST', { label, days: Number(days), showLiving })
      setFresh(`${location.origin}${result.path}`)
      setLabel('')
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal membuat tautan.')
    } finally {
      setBusy(false)
    }
  }
  async function revoke(share: Share) {
    try { await request(`/api/silsilah/shares/${share.id}`, 'DELETE') } catch (error) { toast.error(error instanceof RequestError ? error.message : 'Gagal mencabut tautan.') }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Tautan baca-saja</CardTitle>
      <CardDescription>Siapa pun yang memegang tautan bisa melihat silsilah tanpa akun. Yang terlihat: nama dan tahun orang yang sudah wafat, serta semua hubungan keluarga, termasuk anak-anak. Orang yang masih hidup tampil tanpa nama, misalnya “Cucu laki-laki Hartono · masih hidup”. Catatan, alamat, dan foto tidak pernah terlihat.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); if (!busy) void create() }}>
        <Field htmlFor="sh-label" label="Label (opsional)"><Input id="sh-label" maxLength={80} onChange={(event) => setLabel(event.target.value)} value={label} /></Field>
        <Field htmlFor="sh-days" label="Berlaku">
          <select className={selectClass} id="sh-days" onChange={(event) => setDays(event.target.value)} value={days}>
            <option value="7">7 hari</option><option value="30">30 hari</option><option value="90">90 hari</option>
          </select>
        </Field>
        <label className="flex w-full items-center gap-2 text-sm"><Checkbox checked={showLiving} onCheckedChange={(checked) => setShowLiving(checked === true)} />Tampilkan juga nama orang yang masih hidup, termasuk anak-anak</label>
        <Button disabled={busy} type="submit">Buat tautan</Button>
      </form>
      {fresh ? <div className="space-y-2 rounded-lg border bg-muted p-3">
        <p className="text-sm font-medium">Salin tautan ini sekarang; tidak akan ditampilkan lagi.</p>
        <div className="flex gap-2"><Input aria-label="Tautan baru" readOnly value={fresh} /><Button onClick={() => { void navigator.clipboard.writeText(fresh); toast.success('Tautan disalin.') }} size="icon" variant="outline"><Copy /></Button></div>
      </div> : null}
      {shares.data?.shares.length ? <ul className="divide-y rounded-lg border">
        {shares.data.shares.map((share) => {
          const live = !share.revoked && Date.parse(share.expiresAt) > Date.now()
          return <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm" key={share.id}>
            <span>{share.label || 'Tanpa label'} <span className="text-muted-foreground">· {share.showLiving ? 'semua nama terlihat' : 'nama yang masih hidup disembunyikan'} · dibuat {when.format(new Date(share.createdAt))} oleh {share.createdBy} · sampai {when.format(new Date(share.expiresAt))}</span></span>
            {live ? <Button onClick={() => void revoke(share)} size="sm" variant="ghost">Cabut</Button> : <Badge variant="secondary">{share.revoked ? 'Dicabut' : 'Kedaluwarsa'}</Badge>}
          </li>
        })}
      </ul> : null}
    </CardContent>
  </Card>
}

/** Who may edit the tree, and which person each account is. Admin only. */
export default function MembersPage() {
  const access = useQuery({ queryKey: [ACCESS_URL], queryFn: () => request<{ me: AccessInfo; accounts?: AccessRow[] }>(ACCESS_URL) })
  const { people } = useTree()
  const [busy, setBusy] = useState<number>()

  if (access.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48 w-full" /></div>
  const accounts = access.data?.accounts
  if (!accounts) return <PageHeader title="Anggota" description="Halaman ini hanya untuk admin." />

  async function change(row: AccessRow, body: { canEdit?: boolean; personId?: string | null }) {
    setBusy(row.userId)
    try {
      await request(`/api/silsilah/access/${row.userId}`, 'PATCH', body)
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan. Coba lagi.')
    } finally {
      setBusy(undefined)
    }
  }

  return <div className="space-y-6">
    <PageHeader title="Anggota" description="Untuk mengundang keluarga, buat akun untuknya lalu berikan nama pengguna dan kata sandinya. Akun baru hanya bisa melihat, sampai Anda mengizinkannya menyunting."
      actions={<Button asChild variant="outline"><a href="/admin/users">Undang keluarga (buat akun)</a></Button>} />
    <div className="rounded-lg border">
      <Table>
        <TableHeader className="max-md:sr-only"><TableRow><TableHead>Akun</TableHead><TableHead>Peran</TableHead><TableHead>Boleh menyunting</TableHead><TableHead>Orang di silsilah</TableHead></TableRow></TableHeader>
        <TableBody>
          {accounts.map((row) => <TableRow className="max-md:flex max-md:flex-col max-md:py-2" key={row.userId}>
            <TableCell className="font-medium">{row.username}{row.active ? null : <Badge className="ml-2" variant="secondary">Nonaktif</Badge>}</TableCell>
            <TableCell className="max-md:py-0 max-md:text-muted-foreground">{row.role === 'admin' ? 'Admin' : 'Anggota'}</TableCell>
            <TableCell>
              <span aria-hidden="true" className="mr-2 text-sm md:hidden">Boleh menyunting:</span>
              {row.role === 'admin'
                ? <span className="text-sm text-muted-foreground">Selalu</span>
                : <Switch aria-label={`Boleh menyunting: ${row.username}`} checked={row.canEdit} disabled={busy === row.userId} onCheckedChange={(checked) => void change(row, { canEdit: checked })} />}
            </TableCell>
            <TableCell className="max-md:whitespace-normal">
              <p aria-hidden="true" className="mb-1 text-sm md:hidden">Akun ini adalah:</p>
              <div className="silsilah-tree flex items-center gap-2 rounded-md">
                <div className="min-w-48 flex-1">
                  <FocusPersonPicker emptyLabel="Belum ditautkan" label={row.username} onSelect={(id) => void change(row, { personId: id })} people={people} personId={row.personId ?? undefined} t={t} />
                </div>
                {row.personId ? <Button disabled={busy === row.userId} onClick={() => void change(row, { personId: null })} size="sm" variant="ghost">Lepas</Button> : null}
              </div>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
    <SharesCard />
  </div>
}
