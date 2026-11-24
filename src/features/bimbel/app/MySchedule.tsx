/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { CalendarDays } from 'lucide-react'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { clock, type Session } from '../contract'
import { WEEKDAY_NAMES } from '../settings'
import { useDefaults, useMe } from './me'
import { weekdayOf } from '../time'

/** "Jadwal saya": the teacher's week across branches, today first. */
export default function MySchedule() {
  const { me, loading } = useMe()
  const defaults = useDefaults()
  const query = useQuery<{ items: Session[]; weekdays: number[] }>({ queryKey: ['/api/bimbel/me/schedule'], enabled: me?.role === 'guru' })
  if (loading || query.isLoading || !defaults) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'guru') return <EmptyState icon={CalendarDays} title="Halaman ini untuk guru" description="Admin mengatur jadwal di menu Jadwal." />
  const items = query.data?.items ?? []
  const today = weekdayOf(defaults.today)
  const days = [...new Set(items.map(item => item.weekday))].sort((a, b) => ((a - today + 7) % 7) - ((b - today + 7) % 7))
  return (
    <div className="space-y-6">
      <PageHeader title="Jadwal saya" description="Sesi mengajar Anda di semua cabang." />
      {days.length === 0 ? <EmptyState icon={CalendarDays} title="Belum ada jadwal" description="Admin cabang akan mengatur sesi Anda." /> : days.map(day => (
        <section key={day} className="space-y-2">
          <h2 className="text-sm font-semibold">{WEEKDAY_NAMES[day]}{day === today && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Hari ini</span>}</h2>
          <ul className="divide-y rounded-lg border">
            {items.filter(item => item.weekday === day).map(item => (
              <li key={item.id} className="flex items-center gap-4 px-4 py-3">
                <div className="w-28 shrink-0 font-medium tabular-nums">{clock(item.startMin)}–{clock(item.endMin)}</div>
                <div className="min-w-0"><div className="truncate">{item.studentName ?? 'Tanpa siswa'}</div><div className="truncate text-sm text-muted-foreground">{item.branchName}</div></div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
