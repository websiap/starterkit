/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { BarChart3, BookOpen, History, Pencil, Plus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { Outlet } from '../contract'
import { ResponsiveTable } from './MobileCards'

type Dialog = { kind: 'create' } | { kind: 'edit'; outlet: Outlet }

/** Reusable branches/outlets panel for Pengaturan → Cabang tab and the standalone company outlets page. */
export function OutletsPanel({ companyId, activeOutletId, hideHeading = false, showCompanyLinks = false }: {
  companyId: number | string
  activeOutletId?: number
  hideHeading?: boolean
  showCompanyLinks?: boolean
}) {
  const base = `/api/resto/companies/${companyId}`
  const outlets = useQuery<{ outlets: Outlet[] }>({ queryKey: [`${base}/outlets`] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const done = (message: string) => { toast.success(message); setDialog(null) }

  return <section className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        {!hideHeading && <h1 className="text-2xl font-semibold tracking-tight">Outlet</h1>}
        <p className="text-sm text-muted-foreground">Setiap outlet punya kode unik pada nomor nota. Kode tidak bisa diubah setelah dibuat.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {showCompanyLinks && <>
          <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/report`}><BarChart3 />Laporan</Link></Button>
          <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/audit`}><History />Riwayat</Link></Button>
          <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/catalog`}><BookOpen />Katalog</Link></Button>
          <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/members`}><Users />Staf</Link></Button>
        </>}
        <Button onClick={() => setDialog({ kind: 'create' })} disabled={!outlets.data}><Plus />Tambah outlet</Button>
      </div>
    </div>
    {outlets.isPending && <Skeleton className="h-40 w-full" />}
    {outlets.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlets.error.message}</AlertDescription></Alert>}
    {outlets.data && <ResponsiveTable
      rows={outlets.data.outlets}
      rowKey={(o) => o.id}
      empty="Belum ada outlet."
      cardTitle={(o) => <div className="flex flex-wrap items-center gap-2 font-medium">
        <Link className="inline-block py-0.5 underline-offset-4 hover:underline" to={`/app/resto/o/${o.id}`}>{o.name}</Link>
        {activeOutletId === o.id && <Badge variant="secondary">Sedang dibuka</Badge>}
      </div>}
      cardFields={[
        { id: 'code', label: 'Kode', className: 'font-mono', cell: (o) => o.code },
        { id: 'address', label: 'Alamat', className: 'text-muted-foreground', cell: (o) => o.address || '—' },
        { id: 'timezone', label: 'Zona waktu', cell: (o) => o.timezone },
        { id: 'status', label: 'Status', cell: (o) => <Badge variant={o.active ? 'outline' : 'secondary'}>{o.active ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
      columns={[
        { id: 'code', header: 'Kode', cellClassName: 'font-mono', cell: (o) => o.code },
        {
          id: 'name', header: 'Nama', cellClassName: 'font-medium',
          cell: (o) => <div className="flex flex-wrap items-center gap-2">
            <Link className="inline-block py-1 underline-offset-4 hover:underline" to={`/app/resto/o/${o.id}`}>{o.name}</Link>
            {activeOutletId === o.id && <Badge variant="secondary">Sedang dibuka</Badge>}
          </div>,
        },
        { id: 'address', header: 'Alamat', cellClassName: 'text-muted-foreground', cell: (o) => o.address || '—' },
        { id: 'timezone', header: 'Zona waktu', cell: (o) => o.timezone },
        { id: 'status', header: 'Status', cell: (o) => <Badge variant={o.active ? 'outline' : 'secondary'}>{o.active ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
      actions={(o) => <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah ${o.name}`} onClick={() => setDialog({ kind: 'edit', outlet: o })}><Pencil /></Button>}
    />}

    {dialog?.kind === 'create' && <FormDialog title="Tambah outlet" description="Kode dipakai pada nomor nota dan tidak bisa diubah nanti." submit="Tambah outlet" busyLabel="Menambah…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        await request(`${base}/outlets`, 'POST', { code: data.get('code'), name: data.get('name'), address: data.get('address') })
        done(`${data.get('name')} ditambahkan.`)
      }}>
      <div className="grid gap-2">
        <Label htmlFor="outlet-code">Kode</Label>
        <Input id="outlet-code" name="code" required minLength={2} maxLength={8} pattern="[A-Za-z0-9]{2,8}" autoComplete="off" className="uppercase" aria-describedby="outlet-code-help" />
        <p id="outlet-code-help" className="text-xs text-muted-foreground">2–8 huruf atau angka, misalnya MLG1.</p>
      </div>
      <div className="grid gap-2"><Label htmlFor="outlet-name">Nama</Label><Input id="outlet-name" name="name" required maxLength={100} autoComplete="off" /></div>
      <div className="grid gap-2"><Label htmlFor="outlet-address">Alamat</Label><Input id="outlet-address" name="address" maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'edit' && <FormDialog title={`Ubah ${dialog.outlet.name}`} description={`Kode ${dialog.outlet.code} tetap.`} submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        await request(`${base}/outlets/${dialog.outlet.id}`, 'PUT', { name: data.get('name'), address: data.get('address'), timezone: data.get('timezone'), active: data.get('active') !== null })
        done('Outlet disimpan.')
      }}>
      <div className="grid gap-2"><Label htmlFor="edit-name">Nama</Label><Input id="edit-name" name="name" required maxLength={100} defaultValue={dialog.outlet.name} autoComplete="off" /></div>
      <div className="grid gap-2"><Label htmlFor="edit-address">Alamat</Label><Input id="edit-address" name="address" maxLength={300} defaultValue={dialog.outlet.address} autoComplete="off" /></div>
      <div className="grid gap-2">
        <Label htmlFor="edit-timezone">Zona waktu</Label>
        <Input id="edit-timezone" name="timezone" required maxLength={64} list="zones" defaultValue={dialog.outlet.timezone} autoComplete="off" aria-describedby="edit-timezone-help" />
        <datalist id="zones"><option value="Asia/Jakarta" /><option value="Asia/Makassar" /><option value="Asia/Jayapura" /></datalist>
        <p id="edit-timezone-help" className="text-xs text-muted-foreground">Dipakai untuk nomor nota harian dan laporan. Terkunci setelah outlet punya pesanan pertama.</p>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="edit-active" name="active" defaultChecked={dialog.outlet.active} />
        <Label htmlFor="edit-active">Outlet aktif</Label>
      </div>
    </FormDialog>}
  </section>
}

export default function CompanyOutlets() {
  const { companyId } = useParams()
  if (!companyId) return null
  return <div className="max-w-5xl"><OutletsPanel companyId={companyId} showCompanyLinks /></div>
}
