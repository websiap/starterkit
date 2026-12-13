/** @jsxImportSource react */
// What needs an admin now: open incidents, then who is on duty, then today's numbers. Refreshes by itself.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { dayStart, dueAt, duration, localDate, now, when } from '../app/format'
import { IncidentRow } from '../app/incident-forms'
import { FormError, Rows } from '../app/parts'
import type { Overview } from '../contract'
import { IncidentDrawer } from './IncidentDrawer'

const KEY = 'posjaga-seen-incidents'
/** The open incidents this browser has shown in detail; on first use, all that are there. */
function useSeen(ids: string[] | undefined) {
  const [seen, setSeen] = useState<string[] | null>(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as string[] | null } catch { return null } })
  const keep = (next: string[]) => { setSeen(next); try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* the marker is a convenience */ } }
  useEffect(() => { if (ids && seen === null) keep(ids) }, [ids, seen])
  return { isNew: (id: string) => seen !== null && !seen.includes(id), mark: (id: string) => keep([...(seen ?? []).filter((known) => known !== id && ids?.includes(known)), id]) }
}

export default function Home() {
  const [today, setToday] = useState(() => localDate(new Date()))
  const { data, error } = useQuery<Overview>({ queryKey: [`/api/admin/posjaga/overview?from=${dayStart(today)}`], refetchInterval: 20_000 })
  useEffect(() => { const timer = setInterval(() => setToday(localDate(new Date())), 60_000); return () => clearInterval(timer) }, [])
  const [open, setOpen] = useState<string | null>(null)
  const { isNew, mark } = useSeen(data?.incidents.map((incident) => incident.id))
  const incidents = data?.incidents ?? []
  return <div className="space-y-8">
    <PageHeader title="Beranda" description="Diperbarui otomatis setiap 20 detik." />
    {error && <FormError>{data ? 'Belum bisa memperbarui. Data di bawah mungkin tidak terbaru.' : error.message}</FormError>}
    {!data ? !error && <Skeleton className="h-64 w-full" /> : <>
      <section className="space-y-3"><div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Kejadian belum selesai ({incidents.length})</h2><Button asChild variant="link" size="sm"><Link to="/admin/incidents">Semua kejadian</Link></Button></div>
        {incidents.length === 0 ? <EmptyState icon={CircleCheck} title="Semua kejadian sudah selesai" /> : <Rows>{[...incidents].sort((a, b) => Number(isNew(b.id)) - Number(isNew(a.id)) || b.occurred_at - a.occurred_at).map((incident) => <IncidentRow key={incident.id} incident={incident} fresh={isNew(incident.id)} onOpen={() => { setOpen(incident.id); mark(incident.id) }} />)}</Rows>}
      </section>
      <section className="space-y-3"><h2 className="font-semibold">Sedang jaga ({data.onDuty.length})</h2>
        {data.onDuty.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Tidak ada petugas yang sedang jaga.</p> : <ul className="divide-y rounded-xl border bg-card">{data.onDuty.map((shift) => { const over = now() - dueAt(shift); return <li key={shift.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
          <div><p className="font-medium">{shift.officer}</p><p className="text-muted-foreground">Shift {shift.slot_name}, mulai {when(shift.started_at)}</p></div>
          <p className={over > 1800 ? 'font-medium text-warning' : 'text-muted-foreground'}>{over > 0 ? `Belum ditutup, lewat ${duration(over)}` : `Selesai ${shift.ends}`}</p></li> })}</ul>}
      </section>
      <section className="space-y-3"><h2 className="font-semibold">Hari ini</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tamu di dalam" value={data.inside} hint="orang, saat ini" /><StatCard label="Tamu datang" value={data.today.visits} hint="orang" />
        <StatCard label="Kejadian" value={data.today.incidents} /><StatCard label="Laporan masuk" value={data.today.reports} /></div></section>
    </>}
    <IncidentDrawer id={open} known={incidents.find((incident) => incident.id === open)} onClose={() => setOpen(null)} />
  </div>
}
