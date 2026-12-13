/** @jsxImportSource react */
// One submitted report, for its officer and for admins, also on paper.
import { useState, type ReactNode } from 'react'
import { Printer } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { CONDITIONS, GUEST_TYPES, activityLabel, type Guest, type Incident, type Report } from '../contract'
import { clock, dateTime, duration, longDate, mapLink, when } from './format'
import { GuestDetail } from './guest-forms'
import { IncidentDetail } from './incident-forms'
import { Row, Rows, StatusBadge } from './parts'

// On paper: light colours whatever the theme, without the app around the report.
const PRINT = `@media print {
  :root, .dark { color-scheme: light; --background: #fff; --foreground: #111; --card: #fff; --card-foreground: #111; --muted-foreground: #444; --border: #bbb; --warning: #8a4b00; --success: #18794e; --destructive: #b3382b }
  html, body { background: #fff !important }
  [data-slot="sidebar"], header:has([data-slot="breadcrumb"]), nav, .no-print { display: none !important }
  main { padding: 0 !important }
  li { break-inside: avoid }
  .truncate { white-space: normal !important; overflow: visible !important }
}`
const Place = ({ label, lat, lng }: { label: string; lat: number | null; lng: number | null }) => lat === null || lng === null ? <span>{label}: lokasi tidak tercatat</span> : <a className="underline underline-offset-4" href={mapLink(lat, lng)} target="_blank" rel="noreferrer">{label}: lihat peta</a>
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="space-y-2"><h2 className="font-semibold">{title}</h2>{children}</section>
const None = ({ children }: { children: string }) => <p className="text-sm text-muted-foreground">{children}</p>

export function ReportView({ report, actions }: { report: Report; actions?: ReactNode }) {
  const [guest, setGuest] = useState<Guest | null>(null)
  const [incident, setIncident] = useState<Incident | null>(null)
  const { a, b, e } = report.data
  const late = report.received_at - report.submitted_at > 600
  return <article className="space-y-8">
    <style>{PRINT}</style>
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        {report.institution && <p className="text-sm text-muted-foreground">{report.institution}</p>}
        <h1 className="text-2xl font-semibold tracking-tight">Laporan shift {report.slot_name}</h1>
        <p>{report.officer}, {longDate(report.started_at)}</p>
        <p className="text-sm text-muted-foreground tabular-nums">Jadwal {report.starts} sampai {report.ends}. Dijalankan {when(report.started_at)} sampai {when(report.submitted_at)} ({duration(report.submitted_at - report.started_at)}).</p>
        {late && <p className="text-sm text-muted-foreground">Baru diterima server {dateTime(report.received_at)}, karena HP petugas tidak tersambung.</p>}
        <p className="no-print flex flex-wrap gap-x-4 text-sm text-muted-foreground"><Place label="Mulai" lat={report.start_lat} lng={report.start_lng} /><Place label="Kirim" lat={report.submit_lat} lng={report.submit_lng} /></p>
      </div>
      <div className="no-print flex gap-2"><Button variant="outline" onClick={() => window.print()}><Printer />Cetak</Button>{actions}</div>
    </header>
    <Section title="A. Kondisi pos"><dl className="grid gap-x-8 sm:grid-cols-2">{CONDITIONS.map(({ key, label, choices }) => { const value = a?.[key] ?? 0; return <div key={key} className="flex justify-between gap-4 border-b py-2 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className={cn('font-medium', value === 1 && 'text-warning')}>{choices[value]}</dd></div> })}</dl></Section>
    <Section title={`B. Patroli dan pengawasan (${b?.length ?? 0})`}>{!b?.length ? <None>Tidak ada patroli yang dicatat.</None> : <ul className="divide-y rounded-xl border">{[...b].sort((x, y) => `${x.date}${x.time}`.localeCompare(`${y.date}${y.time}`)).map((activity) => <li key={activity.id} className="flex gap-4 px-4 py-2.5 text-sm">
      <time className="text-muted-foreground tabular-nums">{activity.time}</time><div className="min-w-0 flex-1"><p className="font-medium">{activityLabel(activity.key)}</p>{activity.note && <p className="whitespace-pre-wrap text-muted-foreground">{activity.note}</p>}</div><span className={activity.result === 'finding' ? 'font-medium text-warning' : 'text-muted-foreground'}>{activity.result === 'finding' ? 'Temuan' : 'Aman'}</span></li>)}</ul>}</Section>
    <Section title={`C. Tamu (${report.guests.length})`}>{!report.guests.length ? <None>Tidak ada tamu pada shift ini.</None> : <Rows>{report.guests.map((item) => <Row key={item.id} onOpen={() => setGuest(item)} title={item.name}
      detail={[GUEST_TYPES[item.type], `${item.people} orang`, item.overnight && 'menginap', `datang ${when(item.arrived_at)}`, item.remaining === 0 ? `keluar ${clock(new Date((item.exits.at(-1)?.exited_at ?? 0) * 1000))}` : `${item.remaining} masih di dalam saat laporan dikirim`].filter(Boolean).join(' · ')} />)}</Rows>}</Section>
    <Section title={`D. Kejadian (${report.incidents.length})`}>{!report.incidents.length ? <None>Tidak ada kejadian pada shift ini.</None> : <ul className="divide-y rounded-xl border">{report.incidents.map((item) => <li key={item.id} className="space-y-2 px-4 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{item.place}</span><time className="text-muted-foreground tabular-nums">{when(item.occurred_at)}</time><StatusBadge status={item.status} /></p>
      <p className="whitespace-pre-wrap">{item.description}</p>
      {item.updates.filter((update) => update.note).map((update) => <p key={update.id} className="whitespace-pre-wrap text-muted-foreground"><span className="tabular-nums">{when(update.changed_at)}</span> {update.officer}: {update.note}</p>)}
      <Button variant="outline" className="no-print h-10" onClick={() => setIncident(item)}>{[item.photos.length && `${item.photos.length} foto`, item.audio.length && 'rekaman suara'].filter(Boolean).join(', ') || 'Detail'}</Button>
    </li>)}</ul>}</Section>
    <Section title="E. Kerusakan dan temuan">{!e || e.none ? <None>Tidak ada.</None> : <dl className="space-y-2 text-sm">{([['Kerusakan', e.damage], ['Temuan', e.found], ['Dilaporkan kepada', e.reportedTo]] as const).filter(([, text]) => text).map(([label, text]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap">{text}</dd></div>)}</dl>}</Section>
    <GuestDetail guest={guest} onClose={() => setGuest(null)} />
    <IncidentDetail incident={incident} onClose={() => setIncident(null)} />
  </article>
}

export const reportLine = (report: { visits: number; incidents: number; activities: number }) => `${report.activities} patroli, ${report.visits} tamu, ${report.incidents} kejadian`
