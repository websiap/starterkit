/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { EventDetail } from '../../contract'
import { describeRule, generateDates, parseRule, WEEKDAY_LABELS, WEEKDAYS, type RecurrenceRule, type Weekday } from '../../recurrence'
import { errorMessage } from '../format'
import { CountInput } from '../money'
import { useUnsavedForm } from '../Unsaved'

type Form = {
  frequency: RecurrenceRule['frequency']
  interval: number
  days_of_week: Weekday[]
  monthly_by: 'day_of_month' | 'week_position'
  days_of_month: number[]
  position: 1 | 2 | 3 | 4 | -1
  day: Weekday
  times: { time: string; duration_minutes: number; label: string }[]
  start: string
  end_mode: 'until' | 'count'
  until: string
  count: number
  excluded_dates: string[]
  default_capacity: number | null
}

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
const plusMonths = (day: string, months: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10) }

function formOf(rule: RecurrenceRule | null): Form {
  const start = rule?.start ?? today()
  return {
    frequency: rule?.frequency ?? 'weekly', interval: rule?.interval ?? 1, days_of_week: rule?.days_of_week ?? ['sat'],
    monthly_by: rule?.monthly?.by ?? 'day_of_month', days_of_month: rule?.monthly?.by === 'day_of_month' ? rule.monthly.days : [1],
    position: rule?.monthly?.by === 'week_position' ? rule.monthly.position : 1, day: rule?.monthly?.by === 'week_position' ? rule.monthly.day : 'sat',
    times: rule?.times.map((t) => ({ time: t.time, duration_minutes: t.duration_minutes, label: t.label ?? '' })) ?? [{ time: '09:00', duration_minutes: 120, label: '' }],
    start, end_mode: rule?.count ? 'count' : 'until', until: rule?.until ?? plusMonths(start, 3), count: rule?.count ?? 10,
    excluded_dates: rule?.excluded_dates ?? [], default_capacity: rule?.default_capacity ?? null,
  }
}

function ruleOf(form: Form): unknown {
  return {
    frequency: form.frequency, interval: form.interval, start: form.start, excluded_dates: form.excluded_dates, default_capacity: form.default_capacity,
    times: form.times.map((t) => ({ time: t.time, duration_minutes: t.duration_minutes, ...(t.label.trim() ? { label: t.label.trim() } : {}) })),
    ...(form.end_mode === 'until' ? { until: form.until } : { count: form.count }),
    ...(form.frequency === 'weekly' ? { days_of_week: form.days_of_week } : {}),
    ...(form.frequency === 'monthly' ? { monthly: form.monthly_by === 'day_of_month' ? { by: 'day_of_month', days: form.days_of_month } : { by: 'week_position', position: form.position, day: form.day } } : {}),
  }
}

const UNITS = { daily: 'hari', weekly: 'minggu', monthly: 'bulan' } as const
const POSITIONS = [[1, 'Pertama'], [2, 'Kedua'], [3, 'Ketiga'], [4, 'Keempat'], [-1, 'Terakhir']] as const

/** The recurring schedule (Hi.Events' schedule drawer): the rule, a sentence that reads it back, and what it creates. */
export function RuleSheet({ event, open, onOpenChange }: { event: EventDetail; open: boolean; onOpenChange: (open: boolean) => void }) {
  const initial = useMemo(() => formOf(event.recurrence), [event.recurrence])
  const [form, setForm] = useState(initial)
  const [excluded, setExcluded] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || excluded !== ''
  useUnsavedForm(dirty, busy)
  const rule = parseRule(ruleOf(form))
  const preview = rule ? generateDates(rule, event.timezone) : null

  async function save() {
    if (!rule) return toast.error('Lengkapi aturan jadwal dulu.')
    setBusy(true)
    try {
      const result = await request<{ added: number; removed: number; updated: number; truncated: boolean }>(`/api/admin/acara/${event.id}/jadwal/aturan`, 'PUT', ruleOf(form))
      toast.success(`Jadwal disimpan: ${result.added} ditambah, ${result.removed} dihapus.`)
      onOpenChange(false)
    } catch (failure) { toast.error(errorMessage(failure, 'Gagal menyimpan jadwal.')) }
    finally { setBusy(false) }
  }

  return <FormSheet open={open} onOpenChange={onOpenChange} wide dirty={dirty} busy={busy} onSubmit={() => void save()}
    title={event.recurrence ? 'Ubah jadwal berulang' : 'Atur jadwal berulang'} submitLabel={event.recurrence ? 'Simpan jadwal' : 'Buat jadwal'}
    description="Tanggal yang sudah diubah manual atau sudah punya pesanan tetap dipertahankan.">
    <div className={cn('rounded-lg border p-4', rule ? 'border-primary/30 bg-primary/5' : 'border-dashed')} aria-live="polite">
      {rule && preview ? <>
        <p className="font-medium">{describeRule(rule, event.timezone)}</p>
        <p className="text-sm text-muted-foreground">Akan menghasilkan {preview.dates.length} jadwal{preview.truncated ? ' (dibatasi 400; perpendek periodenya)' : ''}.</p>
      </> : <p className="text-sm text-muted-foreground">Lengkapi aturan untuk melihat ringkasannya.</p>}
    </div>

    <div className="space-y-2">
      <Label>Ulangi setiap</Label>
      <div className="flex flex-wrap items-center gap-2">
        <CountInput aria-label="Selang" className="w-20" value={form.interval} onChange={(v) => set('interval', Math.max(1, Math.min(99, v ?? 1)))} />
        <Select value={form.frequency} onValueChange={(v) => set('frequency', v as Form['frequency'])}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>{(Object.keys(UNITS) as Form['frequency'][]).map((f) => <SelectItem key={f} value={f}>{UNITS[f]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>

    {form.frequency === 'weekly' && <div className="space-y-2">
      <Label>Pada hari</Label>
      <div className="flex flex-wrap gap-2">{WEEKDAYS.map((day) => {
        const on = form.days_of_week.includes(day)
        return <button key={day} type="button" aria-pressed={on} onClick={() => set('days_of_week', on ? form.days_of_week.filter((d) => d !== day) : [...form.days_of_week, day])}
          className={cn('rounded-full border px-3 py-1.5 text-sm', on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}>{WEEKDAY_LABELS[day].slice(0, 3)}</button>
      })}</div>
    </div>}

    {form.frequency === 'monthly' && <div className="space-y-3">
      <Select value={form.monthly_by} onValueChange={(v) => set('monthly_by', v as Form['monthly_by'])}>
        <SelectTrigger className="w-full sm:w-72"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="day_of_month">Pada tanggal tertentu</SelectItem><SelectItem value="week_position">Pada hari tertentu (mis. Jumat terakhir)</SelectItem></SelectContent>
      </Select>
      {form.monthly_by === 'day_of_month'
        ? <div className="grid grid-cols-7 gap-1 sm:w-80">{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
          const on = form.days_of_month.includes(d)
          return <button key={d} type="button" aria-pressed={on} onClick={() => set('days_of_month', on ? form.days_of_month.filter((x) => x !== d) : [...form.days_of_month, d].sort((a, b) => a - b))}
            className={cn('h-8 rounded-md border text-sm tabular-nums', on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}>{d}</button>
        })}</div>
        : <div className="flex flex-wrap gap-2">
          <Select value={String(form.position)} onValueChange={(v) => set('position', Number(v) as Form['position'])}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{POSITIONS.map(([value, label]) => <SelectItem key={value} value={String(value)}>{label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={form.day} onValueChange={(v) => set('day', v as Weekday)}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{WEEKDAYS.map((d) => <SelectItem key={d} value={d}>{WEEKDAY_LABELS[d]}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
      <p className="text-xs text-muted-foreground">Bulan tanpa tanggal yang dipilih (mis. 31) dilewati.</p>
    </div>}

    <div className="space-y-2">
      <Label>Jam</Label>
      <p className="text-xs text-muted-foreground">Tambahkan beberapa jam jika ada lebih dari satu sesi per hari.</p>
      {form.times.map((t, i) => <div key={i} className="grid grid-cols-[7rem_7rem_minmax(0,1fr)_auto] items-center gap-2">
        <Input type="time" aria-label={`Jam sesi ${i + 1}`} required value={t.time} onChange={(e) => set('times', form.times.map((x, j) => j === i ? { ...x, time: e.target.value } : x))} />
        <div className="flex items-center gap-1"><CountInput aria-label={`Durasi sesi ${i + 1} (menit)`} value={t.duration_minutes} onChange={(v) => set('times', form.times.map((x, j) => j === i ? { ...x, duration_minutes: v ?? 0 } : x))} /><span className="text-xs text-muted-foreground">mnt</span></div>
        <Input aria-label={`Label sesi ${i + 1}`} maxLength={60} placeholder="Label, mis. Sesi pagi" value={t.label} onChange={(e) => set('times', form.times.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
        <Button type="button" variant="ghost" size="icon" aria-label={`Hapus sesi ${i + 1}`} disabled={form.times.length === 1} onClick={() => set('times', form.times.filter((_, j) => j !== i))}><Trash2 /></Button>
      </div>)}
      <Button type="button" variant="outline" size="sm" disabled={form.times.length >= 10} onClick={() => set('times', [...form.times, { time: '14:00', duration_minutes: form.times[0]?.duration_minutes ?? 120, label: '' }])}><Plus />Tambah jam</Button>
    </div>

    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="rule-start">Mulai dari</Label><Input id="rule-start" type="date" required value={form.start} onChange={(e) => set('start', e.target.value)} /></div>
      <div className="space-y-2">
        <Label>Berakhir</Label>
        <div className="flex gap-2">
          <Select value={form.end_mode} onValueChange={(v) => set('end_mode', v as Form['end_mode'])}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="until">Pada tanggal</SelectItem><SelectItem value="count">Setelah N jadwal</SelectItem></SelectContent>
          </Select>
          {form.end_mode === 'until'
            ? <Input type="date" aria-label="Tanggal berakhir" required min={form.start} value={form.until} onChange={(e) => set('until', e.target.value)} />
            : <CountInput aria-label="Jumlah jadwal" value={form.count} onChange={(v) => set('count', Math.max(1, Math.min(400, v ?? 1)))} />}
        </div>
      </div>
    </div>

    <div className="space-y-2">
      <Label htmlFor="rule-exclude">Kecualikan tanggal</Label>
      <div className="flex gap-2">
        <Input id="rule-exclude" type="date" className="w-48" value={excluded} onChange={(e) => setExcluded(e.target.value)} />
        <Button type="button" variant="outline" disabled={!excluded || form.excluded_dates.includes(excluded)} onClick={() => { set('excluded_dates', [...form.excluded_dates, excluded].sort()); setExcluded('') }}>Tambahkan</Button>
      </div>
      {form.excluded_dates.length > 0 && <div className="flex flex-wrap gap-2">{form.excluded_dates.map((d) => <span key={d} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm">
        {d}<button type="button" aria-label={`Hapus pengecualian ${d}`} onClick={() => set('excluded_dates', form.excluded_dates.filter((x) => x !== d))}><X className="size-3.5" /></button>
      </span>)}</div>}
    </div>

    <div className="space-y-2">
      <Label htmlFor="rule-capacity">Kapasitas bawaan per jadwal</Label>
      <CountInput id="rule-capacity" className="w-40" placeholder="Tanpa batas" value={form.default_capacity} onChange={(v) => set('default_capacity', v)} />
      <p className="text-xs text-muted-foreground">Kosongkan jika hanya dibatasi oleh jumlah tiket.</p>
    </div>

    {!rule && dirty && <Alert><AlertDescription>Periksa lagi: pilih setidaknya satu hari atau tanggal, jam yang valid, dan tanggal berakhir setelah tanggal mulai.</AlertDescription></Alert>}
  </FormSheet>
}
