/** @jsxImportSource react */
// Declared Hijri month starts (after the government's isbat) and the mosque's own agenda days.
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { AGENDA_NAME_MAX, type Calendar } from '../contract'
import type { PrayerConfig } from '../lib/config'
import { HIJRI_MONTHS, hijriDate, tabularStart } from '../lib/hijri'
import { addDays, isoDate, mosqueDate } from '../lib/prayer'

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'
const message = (error: unknown) => (error instanceof Error ? error.message : 'Gagal menyimpan.')

export default function HijriCard({ calendar, config }: { calendar?: Calendar; config: PrayerConfig }) {
  const now = hijriDate(mosqueDate(Date.now(), config.place.utcOffsetMin), config.hijriCorrection, calendar?.monthStarts)
  const [year, setYear] = useState(now.year)
  const [month, setMonth] = useState(now.month === 12 ? 1 : now.month + 1)
  const [start, setStart] = useState('')
  const [agendaDate, setAgendaDate] = useState('')
  const [agendaName, setAgendaName] = useState('')
  const [busy, setBusy] = useState(false)
  const estimate = isoDate(addDays(tabularStart(year, month), -config.hijriCorrection))

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try { await action(); toast.success(done) } catch (error) { toast.error(message(error)) } finally { setBusy(false) }
  }
  const saveStart = (event: FormEvent) => { event.preventDefault(); void run(() => request('/api/admin/mizwala/month-start', 'PUT', { year, month, start }).then(() => setStart('')), 'Awal bulan tersimpan.') }
  const saveAgenda = (event: FormEvent) => { event.preventDefault(); void run(() => request('/api/admin/mizwala/agenda', 'POST', { date: agendaDate, name: agendaName }).then(() => { setAgendaDate(''); setAgendaName('') }), 'Agenda tersimpan.') }

  return <Card>
    <CardHeader><CardTitle>Kalender Hijriah dan agenda</CardTitle>
      <CardDescription>Tanggal Hijriah dihitung otomatis. Setelah sidang isbat, isi tanggal 1 bulan itu supaya TV mengikuti keputusan pemerintah.</CardDescription></CardHeader>
    <CardContent className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4" aria-labelledby="month-starts">
        <h2 id="month-starts" className="font-medium">Awal bulan hasil isbat</h2>
        <form onSubmit={saveStart}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-2"><Label htmlFor="hijri-month">Bulan</Label>
            <select id="hijri-month" className={selectClass} value={month} onChange={event => setMonth(Number(event.target.value))}>{HIJRI_MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select></div>
          <div className="space-y-2"><Label htmlFor="hijri-year">Tahun (H)</Label><Input id="hijri-year" type="number" min={1400} max={1600} value={year} onChange={event => setYear(Number(event.target.value))} /></div>
          <div className="space-y-2"><Label htmlFor="hijri-start">Tanggal 1 jatuh pada</Label><Input id="hijri-start" type="date" required value={start} onChange={event => setStart(event.target.value)} aria-describedby="hijri-estimate" /></div>
          <p id="hijri-estimate" className="text-xs text-muted-foreground sm:col-span-3">Perkiraan hitungan: {estimate}. Isian boleh berbeda paling jauh 3 hari.</p>
          <div className="sm:col-span-3"><Button type="submit">Simpan awal bulan</Button></div>
        </fieldset></form>
        <ul className="divide-y rounded-md border">{calendar?.monthStarts.length ? calendar.monthStarts.map(item =>
          <li key={`${item.year}-${item.month}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span>1 {HIJRI_MONTHS[item.month - 1]} {item.year} H = <strong>{item.start}</strong></span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request('/api/admin/mizwala/month-start', 'PUT', { year: item.year, month: item.month, start: null }), 'Awal bulan dihapus.')}>Hapus</Button>
          </li>) : <li className="px-3 py-2 text-sm text-muted-foreground">Belum ada. Tanggal Hijriah memakai hitungan otomatis.</li>}</ul>
      </section>
      <section className="space-y-4" aria-labelledby="agenda">
        <h2 id="agenda" className="font-medium">Agenda masjid</h2>
        <form onSubmit={saveAgenda}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[160px_1fr]">
          <div className="space-y-2"><Label htmlFor="agenda-date">Tanggal</Label><Input id="agenda-date" type="date" required value={agendaDate} onChange={event => setAgendaDate(event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="agenda-name">Nama agenda</Label><Input id="agenda-name" required maxLength={AGENDA_NAME_MAX} placeholder="Tabligh akbar" value={agendaName} onChange={event => setAgendaName(event.target.value)} /></div>
          <div className="sm:col-span-2"><Button type="submit">Tambah agenda</Button></div>
        </fieldset></form>
        <ul className="divide-y rounded-md border">{calendar?.agenda.length ? calendar.agenda.map(item =>
          <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span><strong className="tabular-nums">{item.date}</strong> · {item.name}</span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(`/api/admin/mizwala/agenda/${item.id}`, 'DELETE'), 'Agenda dihapus.')}>Hapus</Button>
          </li>) : <li className="px-3 py-2 text-sm text-muted-foreground">Belum ada agenda. Hari besar Islam sudah otomatis.</li>}</ul>
      </section>
    </CardContent>
  </Card>
}
