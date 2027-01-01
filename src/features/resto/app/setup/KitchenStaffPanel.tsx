/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { StaffAssignment, Station } from '../../contract'

/** Which stations each kitchen staff member works at. Roles themselves are granted by company admins on the members page. */
export default function KitchenStaffPanel({ outletId }: { outletId: number }) {
  const base = `/api/resto/outlets/${outletId}`
  const staff = useQuery<{ staff: StaffAssignment[] }>({ queryKey: [`${base}/staff`] })
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [`${base}/stations`] })
  const [busy, setBusy] = useState<number | null>(null)
  const error = staff.error ?? stations.error
  const kitchen = staff.data?.staff.filter((s) => s.role === 'kitchen') ?? []

  async function toggle(member: StaffAssignment, stationId: number, on: boolean) {
    const stationIds = on ? [...member.stationIds, stationId] : member.stationIds.filter((id) => id !== stationId)
    setBusy(member.userId)
    try { await request(`${base}/staff/${member.userId}/stations`, 'PUT', { stationIds }); toast.success(`Stasiun ${member.displayName || member.username} disimpan.`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal menyimpan perubahan.') }
    finally { setBusy(null) }
  }

  return <section className="space-y-3" aria-labelledby="kitchen-title">
    <div className="space-y-1"><h2 id="kitchen-title" className="text-lg font-semibold">Staf dapur</h2><p className="text-sm text-muted-foreground">Staf dapur hanya melihat antrean stasiun yang dicentang di sini.</p></div>
    {(staff.isPending || stations.isPending) && !error && <Skeleton className="h-24 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {staff.data && stations.data && (!kitchen.length
      ? <p className="text-sm text-muted-foreground">Belum ada staf dapur di outlet ini. Admin perusahaan menambahkannya lewat halaman anggota.</p>
      : <ul className="grid gap-3">{kitchen.map((member) => {
        const shown = stations.data.stations.filter((s) => s.active || member.stationIds.includes(s.id))
        return <li key={member.userId} className="rounded-lg border p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2"><span className="font-medium">{member.displayName || member.username}</span>{member.displayName && <span className="text-xs text-muted-foreground">{member.username}</span>}{!member.active && <Badge variant="destructive">Nonaktif</Badge>}{!member.stationIds.length && <Badge variant="secondary">Belum ada stasiun</Badge>}</div>
          {!shown.length ? <p className="text-sm text-muted-foreground">Belum ada stasiun aktif.</p> :
            <ul className="flex flex-wrap gap-x-5 gap-y-2">{shown.map((s) => <li key={s.id} className="flex items-center gap-2">
              <Checkbox id={`ks-${member.userId}-${s.id}`} checked={member.stationIds.includes(s.id)} disabled={busy === member.userId} onCheckedChange={(on) => void toggle(member, s.id, on === true)} />
              <Label htmlFor={`ks-${member.userId}-${s.id}`}>{s.name}{!s.active && ' (diarsipkan)'}</Label>
            </li>)}</ul>}
        </li>
      })}</ul>)}
  </section>
}
