/** @jsxImportSource react */
// Petugas: the weekly imam and muadzin per prayer, Friday officers by date, and both from a spreadsheet.
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { RequestError, request } from '@/ui/shared'
import { SCHEDULE_CSV_MAX, type Officers } from '../contract'
import { longDate, OFFICER_PRAYERS, PRAYER_NAMES, WEEKDAYS, type DailyOfficer, type OfficerPrayer } from '../lib/info'
import { DAILY_COLUMNS, FRIDAY_COLUMNS, OFFICER_NAME_MAX } from '../lib/officers-csv'
import { download } from './ScheduleCard'

const OFFICERS = '/api/admin/mizwala/info/officers'
type Grid = Record<string, { imam: string; muadzin: string }>
const slot = (weekday: number, prayer: OfficerPrayer) => `${weekday}-${prayer}`
const today = () => new Date().toLocaleDateString('sv')
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

function gridOf(daily: DailyOfficer[]): Grid {
  return Object.fromEntries(daily.map(o => [slot(o.weekday, o.prayer), { imam: o.imam, muadzin: o.muadzin }]))
}

function WeeklyCard({ daily }: { daily: DailyOfficer[] }) {
  const [grid, setGrid] = useState<Grid>(() => gridOf(daily))
  const [day, setDay] = useState(new Date().getDay())
  const [busy, setBusy] = useState(false)
  useEffect(() => setGrid(gridOf(daily)), [daily])
  const cell = (prayer: OfficerPrayer) => grid[slot(day, prayer)] ?? { imam: '', muadzin: '' }
  const set = (prayer: OfficerPrayer, field: 'imam' | 'muadzin', value: string) => setGrid(g => ({ ...g, [slot(day, prayer)]: { ...cell(prayer), [field]: value } }))
  const copyToAll = () => setGrid(g => {
    const next = { ...g }
    for (let d = 0; d < 7; d++) for (const p of OFFICER_PRAYERS) next[slot(d, p)] = { ...cell(p) }
    return next
  })

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const rows = Object.entries(grid).map(([key, names]) => { const [weekday, prayer] = key.split('-'); return { weekday: Number(weekday), prayer, imam: names.imam.trim(), muadzin: names.muadzin.trim() } })
    try { await request(OFFICERS, 'PUT', { daily: rows }); toast.success('Petugas harian disimpan.') } catch (error) { failed(error) } finally { setBusy(false) }
  }

  return <Card><CardHeader><CardTitle>Petugas harian</CardTitle>
    <CardDescription>Imam dan muadzin tiap sholat, per hari dalam sepekan. Tampil di slide "Petugas sholat hari ini" dan kode <code>{'{imam}'}</code>, <code>{'{muadzin}'}</code>.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Hari">{WEEKDAYS.map((name, d) =>
        <Button key={name} type="button" size="sm" variant={d === day ? 'default' : 'outline'} aria-pressed={d === day} onClick={() => setDay(d)}>{name}</Button>)}</div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3 font-medium">Sholat</th><th className="py-1 pr-3 font-medium">Imam</th><th className="py-1 font-medium">Muadzin</th></tr></thead>
        <tbody>{OFFICER_PRAYERS.map(prayer => <tr key={prayer}>
          <td className="py-1 pr-3">{PRAYER_NAMES[prayer]}</td>
          <td className="py-1 pr-3"><Input aria-label={`Imam ${PRAYER_NAMES[prayer]} ${WEEKDAYS[day]}`} maxLength={OFFICER_NAME_MAX} value={cell(prayer).imam} onChange={e => set(prayer, 'imam', e.target.value)} /></td>
          <td className="py-1"><Input aria-label={`Muadzin ${PRAYER_NAMES[prayer]} ${WEEKDAYS[day]}`} maxLength={OFFICER_NAME_MAX} value={cell(prayer).muadzin} onChange={e => set(prayer, 'muadzin', e.target.value)} /></td>
        </tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><Button type="submit">Simpan petugas harian</Button>
        <Button type="button" variant="outline" onClick={copyToAll}>Salin {WEEKDAYS[day]} ke semua hari</Button></div>
    </fieldset></form></CardContent></Card>
}

function FridayCard({ friday }: { friday: Officers['friday'] }) {
  const [form, setForm] = useState({ date: '', khatib: '', imam: '', muadzin: '' })
  const [busy, setBusy] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const now = today()
  const shown = friday.filter(row => showPast || row.date >= now)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request('/api/admin/mizwala/info/friday', 'POST', form); toast.success('Petugas Jumat disimpan.'); setForm({ date: '', khatib: '', imam: '', muadzin: '' }) } catch (error) { failed(error) } finally { setBusy(false) }
  }
  async function remove(date: string) {
    try { await request(`/api/admin/mizwala/info/friday/${date}`, 'DELETE'); toast.success('Dihapus.') } catch (error) { failed(error) }
  }

  return <Card><CardHeader><CardTitle>Petugas Jumat</CardTitle>
    <CardDescription>Khatib, imam, dan muadzin per tanggal. Tanggal yang sudah ada akan ditimpa. Slide otomatis tampil dari Maghrib hari Kamis (bisa dimatikan di Tampilan layar).</CardDescription></CardHeader>
    <CardContent className="@container space-y-4">
      <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-3 @2xl:grid-cols-[10rem_1fr_1fr_1fr_auto] @2xl:items-end">
        <div className="space-y-1"><Label htmlFor="friday-date">Tanggal (Jumat)</Label><Input id="friday-date" type="date" required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div>
        {(['khatib', 'imam', 'muadzin'] as const).map(field => <div key={field} className="space-y-1"><Label htmlFor={`friday-${field}`} className="capitalize">{field}</Label>
          <Input id={`friday-${field}`} maxLength={OFFICER_NAME_MAX} value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })} /></div>)}
        <Button type="submit">Simpan</Button>
      </fieldset></form>
      <ul className="divide-y rounded-md border text-sm">{shown.length ? shown.map(row => <li key={row.date} className={`flex flex-wrap items-center gap-3 px-3 py-2 ${row.date < now ? 'text-muted-foreground' : ''}`}>
        <strong className="w-56">{longDate(row.date)}</strong>
        <span className="flex-1">{[row.khatib && `Khatib ${row.khatib}`, row.imam && `Imam ${row.imam}`, row.muadzin && `Muadzin ${row.muadzin}`].filter(Boolean).join(' · ')}</span>
        <Button variant="ghost" size="sm" onClick={() => setForm(row)}>Ubah</Button>
        <Button variant="ghost" size="sm" onClick={() => void remove(row.date)}>Hapus</Button>
      </li>) : <li className="px-3 py-3 text-muted-foreground">Belum ada petugas Jumat mendatang.</li>}</ul>
      {friday.some(row => row.date < now) && <Button variant="link" className="px-0" onClick={() => setShowPast(!showPast)}>{showPast ? 'Sembunyikan yang sudah lewat' : 'Tampilkan yang sudah lewat'}</Button>}
    </CardContent></Card>
}

function ImportCard() {
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  async function upload(kind: 'daily' | 'friday', event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setErrors([])
    if (file.size > SCHEDULE_CSV_MAX) { setErrors(['File terlalu besar.']); return }
    setBusy(true)
    try {
      const result = await request<{ imported: number }>(`${OFFICERS}/import`, 'POST', { kind, csv: await file.text() })
      toast.success(`${result.imported} baris diimpor.`)
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) setErrors((error.data as { errors?: string[] }).errors ?? [])
      else failed(error)
    } finally { setBusy(false) }
  }

  const fileButton = (kind: 'daily' | 'friday', label: string) => <Label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground has-[:disabled]:opacity-50">
    {label}<input type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={e => void upload(kind, e)} /></Label>

  return <Card><CardHeader><CardTitle>Impor dari spreadsheet</CardTitle>
    <CardDescription>Simpan sebagai CSV (koma atau titik koma). Baris di file menimpa slot atau tanggal yang sama; lainnya tetap. Bila ada baris salah, tidak ada yang disimpan.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {fileButton('daily', 'Impor petugas harian')}
        <Button type="button" variant="outline" onClick={() => download(`${DAILY_COLUMNS.join(',')}\nSenin,Subuh,Ust. Ahmad,Budi\nSenin,Dzuhur,Ust. Hasan,Candra\n`, 'petugas-harian.csv')}>Template harian</Button>
        {fileButton('friday', 'Impor petugas Jumat')}
        <Button type="button" variant="outline" onClick={() => download(`${FRIDAY_COLUMNS.join(',')}\n2026-12-18,Ust. Ahmad,Ust. Hasan,Budi\n`, 'petugas-jumat.csv')}>Template Jumat</Button>
      </div>
      {errors.length > 0 && <Alert variant="destructive" role="alert"><AlertDescription>
        Tidak ada yang disimpan. Perbaiki baris berikut lalu unggah lagi:
        <ul className="mt-2 list-disc space-y-1 pl-5">{errors.map(error => <li key={error}>{error}</li>)}</ul>
      </AlertDescription></Alert>}
    </CardContent></Card>
}

export default function OfficersTab() {
  const { data, error } = useQuery<Officers>({ queryKey: [OFFICERS] })
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
  return <div className="space-y-6"><WeeklyCard daily={data.daily} /><FridayCard friday={data.friday} /><ImportCard /></div>
}
