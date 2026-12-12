/** @jsxImportSource react */
// Ramadhan: the 30 tarawih nights (made from the first evening), their imam, bilal, kultum, and takjil, and the same
// names from a spreadsheet.
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { getPublicSettings } from '@/ui/site'
import { RequestError, request } from '@/ui/shared'
import { SCHEDULE_CSV_MAX, type Calendar, type Ramadhan } from '../contract'
import { prayerConfig } from '../lib/config'
import { hijriDate } from '../lib/hijri'
import { longDate } from '../lib/info'
import { OFFICER_NAME_MAX, RAMADHAN_COLUMNS } from '../lib/officers-csv'
import { addDays, isoDate, mosqueDate, type MosqueDate } from '../lib/prayer'
import { TAKJIL_MAX, type RamadhanNames, type RamadhanNight } from '../lib/seasonal'
import { download } from './ScheduleCard'

const RAMADHAN = '/api/admin/mizwala/ramadhan'
const FIELDS = [['imam', 'Imam', OFFICER_NAME_MAX], ['bilal', 'Bilal', OFFICER_NAME_MAX], ['kultum', 'Kultum', OFFICER_NAME_MAX], ['takjil', 'Takjil', TAKJIL_MAX]] as const
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

/** The evening before 1 Ramadhan of this Ramadhan (when it is under way) or the next one, by the TV's Hijri calendar. */
function firstEvening(calendar: Calendar | undefined): string {
  const config = prayerConfig(getPublicSettings())
  const hijri = (date: MosqueDate) => hijriDate(date, config.hijriCorrection, calendar?.monthStarts)
  const today = mosqueDate(Date.now(), config.place.utcOffsetMin)
  const now = hijri(today)
  if (now.month === 9) return isoDate(addDays(today, -now.day))
  for (let i = 1; i < 400; i++) {
    const day = addDays(today, i), h = hijri(day)
    if (h.month === 9 && h.day === 1) return isoDate(addDays(day, -1))
  }
  return isoDate(today)
}

function GenerateCard({ nights }: { nights: RamadhanNight[] }) {
  const calendar = useQuery<Calendar>({ queryKey: ['/api/admin/mizwala/calendar'] }).data
  const suggested = useMemo(() => firstEvening(calendar), [calendar])
  const [start, setStart] = useState('')
  const [busy, setBusy] = useState(false)
  const value = start || nights[0]?.date || suggested

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try { await action(); toast.success(done); setStart('') } catch (error) { failed(error) } finally { setBusy(false) }
  }
  function generate(event: FormEvent) {
    event.preventDefault()
    void run(() => request(`${RAMADHAN}/generate`, 'POST', { start: value }), '30 malam dibuat.')
  }

  return <Card><CardHeader><CardTitle>Malam Ramadhan</CardTitle>
    <CardDescription>Malam pertama adalah malam sebelum 1 Ramadhan (tarawih pertama). Perkiraan dari kalender Hijriah: <b>{longDate(suggested)}</b>.
      Bila hasil sidang isbat berbeda, ubah tanggalnya lalu buat ulang: nama petugas tetap ikut nomor malamnya.</CardDescription></CardHeader>
    <CardContent><form onSubmit={generate}><fieldset disabled={busy} className="flex flex-wrap items-end gap-3">
      <div className="space-y-1"><Label htmlFor="ramadhan-start">Malam pertama</Label><Input id="ramadhan-start" type="date" required value={value} onChange={e => setStart(e.target.value)} /></div>
      <Button type="submit">{nights.length ? 'Atur ulang 30 malam' : 'Buat 30 malam'}</Button>
      {nights.length > 0 && <Button type="button" variant="outline" onClick={() => { if (window.confirm('Hapus semua malam beserta nama petugasnya?')) void run(() => request(RAMADHAN, 'DELETE'), 'Semua malam dihapus.') }}>Hapus semua</Button>}
    </fieldset></form></CardContent></Card>
}

function NightsCard({ nights }: { nights: RamadhanNight[] }) {
  const [rows, setRows] = useState<RamadhanNames[]>(nights)
  const [busy, setBusy] = useState(false)
  useEffect(() => setRows(nights), [nights])
  const today = new Date().toLocaleDateString('sv')
  const set = (night: number, field: keyof Omit<RamadhanNames, 'night'>, value: string) => setRows(list => list.map(row => row.night === night ? { ...row, [field]: value } : row))

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request(RAMADHAN, 'PUT', { nights: rows.map(({ night, imam, bilal, kultum, takjil }) => ({ night, imam, bilal, kultum, takjil })) }); toast.success('Petugas Ramadhan disimpan.') } catch (error) { failed(error) } finally { setBusy(false) }
  }

  return <Card><CardHeader><CardTitle>Petugas tiap malam</CardTitle>
    <CardDescription>Tampil di slide "Ramadhan" (buat di menu Slide): malam ini, atau malam berikutnya. Kolom boleh dikosongkan.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="space-y-4">
      <div className="max-h-[32rem] overflow-auto"><table className="w-full text-sm">
        <thead className="sticky top-0 bg-card"><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-medium">Malam</th>{FIELDS.map(([, label]) => <th key={label} className="py-1 pr-2 font-medium">{label}</th>)}</tr></thead>
        <tbody>{nights.map((night, i) => <tr key={night.night} className={night.date === today ? 'bg-muted' : ''}>
          <td className="whitespace-nowrap py-1 pr-2"><b>{night.night}</b> <span className="text-muted-foreground">{longDate(night.date).replace(/ \d{4}$/, '')}</span></td>
          {FIELDS.map(([field, label, max]) => <td key={field} className="py-1 pr-2"><Input aria-label={`${label} malam ke-${night.night}`} maxLength={max} value={rows[i]?.[field] ?? ''} onChange={e => set(night.night, field, e.target.value)} /></td>)}
        </tr>)}</tbody></table></div>
      <Button type="submit">Simpan petugas</Button>
    </fieldset></form></CardContent></Card>
}

function ImportCard({ nights }: { nights: RamadhanNight[] }) {
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setErrors([])
    if (file.size > SCHEDULE_CSV_MAX) { setErrors(['File terlalu besar.']); return }
    setBusy(true)
    try {
      const result = await request<{ imported: number }>(`${RAMADHAN}/import`, 'POST', { csv: await file.text() })
      toast.success(`${result.imported} malam diimpor.`)
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) setErrors((error.data as { errors?: string[] }).errors ?? [])
      else failed(error)
    } finally { setBusy(false) }
  }

  const template = () => download(`${RAMADHAN_COLUMNS.join(',')}\n${nights.map(n => [n.night, n.imam, n.bilal, n.kultum, n.takjil].map(v => /[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n')}\n`, 'petugas-ramadhan.csv')

  return <Card><CardHeader><CardTitle>Impor dari spreadsheet</CardTitle>
    <CardDescription>Kolom <code>{RAMADHAN_COLUMNS.join(',')}</code>, satu baris per nomor malam. Baris di file menimpa malam yang sama; bila ada baris salah, tidak ada yang disimpan.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground has-[:disabled]:opacity-50">
          Impor petugas Ramadhan<input type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={e => void upload(e)} /></Label>
        <Button type="button" variant="outline" onClick={template}>Unduh template</Button>
      </div>
      {errors.length > 0 && <Alert variant="destructive" role="alert"><AlertDescription>
        Tidak ada yang disimpan. Perbaiki baris berikut lalu unggah lagi:
        <ul className="mt-2 list-disc space-y-1 pl-5">{errors.map(error => <li key={error}>{error}</li>)}</ul>
      </AlertDescription></Alert>}
    </CardContent></Card>
}

export default function RamadhanTab() {
  const { data, error } = useQuery<Ramadhan>({ queryKey: [RAMADHAN] })
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
  return <div className="space-y-6"><GenerateCard nights={data.nights} />
    {data.nights.length > 0 && <><NightsCard nights={data.nights} /><ImportCard nights={data.nights} /></>}</div>
}
