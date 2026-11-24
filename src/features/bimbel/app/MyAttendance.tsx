/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ATTENDANCE_LABEL, type MyAttendance } from '../contract'

/** A teacher's own month: totals and one line per day. */
export default function MyAttendancePage() {
  const [month, setMonth] = useState('')
  const query = useQuery<MyAttendance>({ queryKey: [`/api/bimbel/me/attendance${month ? `?bulan=${month}` : ''}`] })
  const data = query.data
  if (!data) return <Skeleton className="h-60 w-full" />
  const totals: [string, number | string][] = [['Hadir', data.totals.hadir], ['Izin', data.totals.izin], ['Sakit', data.totals.sakit], ['Alpa', data.totals.alpa], ['Rata-rata jam', data.totals.hours ?? '–']]
  return (
    <div className="space-y-6">
      <PageHeader title="Kehadiran saya" description="Riwayat absensi dan total bulanan Anda." />
      <Input type="month" className="w-44" aria-label="Bulan" value={month || data.month} onChange={e => setMonth(e.target.value)} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{totals.map(([label, value]) => <div key={label} className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></div>)}</div>
      {data.days.length === 0 ? <EmptyState icon={CalendarCheck} title="Belum ada absensi bulan ini" /> : (
        <ul className="divide-y rounded-lg border">
          {data.days.map(day => (
            <li key={day.date} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div><div className="font-medium">{new Date(`${day.date}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</div><div className="text-xs text-muted-foreground">{day.branchName}{day.method === 'manual' ? ' · dicatat admin' : ''}{day.note ? ` · ${day.note}` : ''}</div></div>
              <div className="text-right">{day.status === 'hadir' ? <span className="tabular-nums">{day.checkIn ?? '–'} – {day.checkOut ?? '…'}</span> : <Badge variant="secondary">{ATTENDANCE_LABEL[day.status]}</Badge>}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
