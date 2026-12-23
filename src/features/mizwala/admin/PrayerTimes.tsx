/** @jsxImportSource react */
// /admin/mizwala/waktu: where the mosque is and how its prayer times are computed, with a live preview computed the
// same way the TV does. The settings are the `sholat` section of the starter's settings (also on /admin/settings).
import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { SettingState, SettingsMap } from '@/features/settings/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { updatePublicSettings } from '@/ui/site'
import type { Calendar, Schedule } from '../contract'
import { prayerConfig, type PrayerConfig } from '../lib/config'
import { hijriDate, hijriLabel, holidayOn } from '../lib/hijri'
import { METHODS } from '../lib/methods'
import { dayTimes, hhmm, isoDate, mosqueDate, PRAYER_LABELS, PRAYER_ORDER } from '../lib/prayer'
import { manualDay } from '../lib/schedule-csv'
import HijriCard from './HijriCard'
import ScheduleCard from './ScheduleCard'

const SETTINGS = '/api/admin/settings'
const KEYS = ['mizwala.latitude', 'mizwala.longitude', 'mizwala.utcOffset', 'mizwala.method', 'mizwala.highland', 'mizwala.ihtiyat', 'mizwala.correctSubuh', 'mizwala.correctDzuhur',
  'mizwala.correctAshar', 'mizwala.correctMaghrib', 'mizwala.correctIsya', 'mizwala.showImsak', 'mizwala.showTerbit', 'mizwala.hijriCorrection'] as const
type Form = Record<(typeof KEYS)[number], unknown>
const CORRECTIONS = [['mizwala.correctSubuh', 'Subuh'], ['mizwala.correctDzuhur', 'Dzuhur'], ['mizwala.correctAshar', 'Ashar'], ['mizwala.correctMaghrib', 'Maghrib'], ['mizwala.correctIsya', 'Isya']] as const
const KEMENAG_TABLE = 'https://bimasislam.kemenag.go.id/jadwal-sholat'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'

const formOf = (settings: SettingsMap) => Object.fromEntries(KEYS.map(key => [key, (settings[key] as SettingState | undefined)?.value])) as Form

export default function PrayerTimesPage() {
  const { data, error } = useQuery<{ settings: SettingsMap }>({ queryKey: [SETTINGS] })
  const calendar = useQuery<Calendar>({ queryKey: ['/api/admin/mizwala/calendar'] }).data
  const schedule = useQuery<Schedule>({ queryKey: ['/api/admin/mizwala/schedule'] }).data
  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status">Memuat pengaturan…</p>
  const saved = prayerConfig(formOf(data.settings))
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Waktu sholat</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Jadwal dihitung di TV dari lokasi dan metode di bawah, jadi tetap jalan tanpa internet. TV yang online menerima perubahan dalam beberapa detik; TV yang offline menyusul saat tersambung lagi.</p></div>
    <LocationCard key={JSON.stringify(formOf(data.settings))} initial={formOf(data.settings)} calendar={calendar} schedule={schedule} />
    <HijriCard calendar={calendar} config={saved} />
    <ScheduleCard schedule={schedule} config={saved} />
  </div>
}

function LocationCard({ initial, calendar, schedule }: { initial: Form; calendar?: Calendar; schedule?: Schedule }) {
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [locating, setLocating] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  useUnsaved(dirty, busy)
  const set = (key: keyof Form, value: unknown) => { setForm({ ...form, [key]: value }); setErrors(({ [key]: _, ...rest }) => rest) }
  const number = (key: keyof Form) => ({
    id: key, type: 'number', inputMode: 'decimal' as const, value: form[key] === undefined || form[key] === null ? '' : String(form[key]),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(key, event.target.value === '' ? null : Number(event.target.value)),
    'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? `${key}-error` : undefined,
  })
  const fieldError = (key: keyof Form) => errors[key] && <p id={`${key}-error`} className="text-xs text-destructive">{errors[key]}</p>

  function locate() {
    if (!navigator.geolocation) { toast.error('Browser ini tidak bisa membaca lokasi.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(position => {
      setLocating(false)
      setForm(current => ({ ...current, 'mizwala.latitude': Number(position.coords.latitude.toFixed(5)), 'mizwala.longitude': Number(position.coords.longitude.toFixed(5)) }))
      toast.success(`Lokasi terbaca (akurasi sekitar ${Math.round(position.coords.accuracy)} m). Periksa lalu simpan.`)
    }, failure => {
      setLocating(false)
      toast.error(failure.code === failure.PERMISSION_DENIED ? 'Izin lokasi ditolak. Izinkan di browser, atau isi koordinat manual.' : 'Lokasi tidak terbaca. Coba lagi atau isi manual.')
    }, { enableHighAccuracy: true, timeout: 15_000 })
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setErrors({})
    try {
      const result = await request<{ settings: SettingsMap }>(`${SETTINGS}/sholat`, 'PUT', { changes: form })
      updatePublicSettings(Object.fromEntries(KEYS.map(key => [key, (result.settings[key] as SettingState | undefined)?.value])))
      toast.success('Waktu sholat tersimpan.')
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) { setErrors((error.data as { errors?: Record<string, string> }).errors ?? {}); toast.error('Periksa isian yang bertanda.') }
      else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const config = prayerConfig(form)
  const lat = form['mizwala.latitude'], lng = form['mizwala.longitude']
  return <Card>
    <CardHeader><CardTitle>Lokasi dan metode</CardTitle><CardDescription>Gunakan tombol GPS dari HP yang sedang berada di masjid, atau isi koordinat dari peta.</CardDescription></CardHeader>
    <CardContent className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <form onSubmit={save}><fieldset disabled={busy} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="mizwala.latitude">Lintang (latitude)</Label><Input {...number('mizwala.latitude')} step="any" required />{fieldError('mizwala.latitude')}</div>
          <div className="space-y-2"><Label htmlFor="mizwala.longitude">Bujur (longitude)</Label><Input {...number('mizwala.longitude')} step="any" required />{fieldError('mizwala.longitude')}</div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={locate} disabled={locating}>{locating ? 'Membaca lokasi…' : 'Pakai lokasi HP ini (GPS)'}</Button>
          {typeof lat === 'number' && typeof lng === 'number' && <Button type="button" variant="ghost" asChild><a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`} target="_blank" rel="noreferrer">Lihat di peta ↗</a></Button>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="mizwala.utcOffset">Zona waktu</Label>
            <select id="mizwala.utcOffset" className={selectClass} value={String(form['mizwala.utcOffset'])} onChange={event => set('mizwala.utcOffset', event.target.value)}>
              <option value="420">WIB (UTC+7)</option><option value="480">WITA (UTC+8)</option><option value="540">WIT (UTC+9)</option>
            </select></div>
          <div className="space-y-2"><Label htmlFor="mizwala.method">Metode hisab</Label>
            <select id="mizwala.method" className={selectClass} value={String(form['mizwala.method'])} onChange={event => set('mizwala.method', event.target.value)}>
              {METHODS.map(method => <option key={method.value} value={method.value}>{method.label}</option>)}
            </select></div>
          <div className="space-y-2"><Label htmlFor="mizwala.ihtiyat">Ihtiyat (menit)</Label><Input {...number('mizwala.ihtiyat')} min={0} max={10} step={1} />{fieldError('mizwala.ihtiyat')}</div>
          <div className="space-y-2"><Label htmlFor="mizwala.hijriCorrection">Koreksi tanggal Hijriah (hari)</Label><Input {...number('mizwala.hijriCorrection')} min={-2} max={2} step={1} />{fieldError('mizwala.hijriCorrection')}</div>
        </div>
        {config.options.method === 'kemenag' && <Highland config={config} onChange={value => set('mizwala.highland', value)} />}
        <fieldset className="space-y-3"><legend className="text-sm font-medium">Koreksi per sholat (menit, boleh negatif)</legend>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">{CORRECTIONS.map(([key, label]) =>
            <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label><Input {...number(key)} min={-30} max={30} step={1} />{fieldError(key)}</div>)}</div>
          {config.options.method === 'kemenag' && (config.options.corrections.dzuhur !== 0 || config.options.corrections.maghrib !== 0) &&
            <p role="status" className="text-xs text-amber-700">Koreksi Dzuhur atau Maghrib terisi. Hitungan KEMENAG sekarang sudah mengikuti tabel resmi, jadi koreksi lama mungkin membuatnya dobel. Cocokkan lagi dengan jadwal kecamatan Anda.</p>}
        </fieldset>
        <div className="flex flex-wrap gap-6">
          {([['mizwala.showImsak', 'Tampilkan Imsak'], ['mizwala.showTerbit', 'Tampilkan Terbit']] as const).map(([key, label]) =>
            <label key={key} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={form[key] !== false} onChange={event => set(key, event.target.checked)} />{label}</label>)}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit">{busy ? 'Menyimpan…' : 'Simpan'}</Button>
          {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        </div>
      </fieldset></form>
      <Preview config={config} calendar={calendar} schedule={schedule} />
    </CardContent>
  </Card>
}

/** Highland or not, decided by comparing today's Maghrib with Kemenag's table for the mosque's own district. */
function Highland({ config, onChange }: { config: PrayerConfig; onChange: (value: boolean) => void }) {
  const today = mosqueDate(Date.now(), config.place.utcOffsetMin)
  const maghrib = (highland: boolean) => hhmm(dayTimes(today, config.place, { ...config.options, highland }).maghrib)
  return <fieldset className="space-y-3"><legend className="text-sm font-medium">Jenis daerah</legend>
    <p id="highland-help" className="text-sm text-muted-foreground">Kemenag memundurkan Maghrib di sebagian kecamatan dataran tinggi. Isi koordinat masjid dulu, buka <a className="underline" href={KEMENAG_TABLE} target="_blank" rel="noreferrer">jadwal Kemenag ↗</a> untuk <strong>kecamatan</strong> Anda, lalu pilih yang Maghrib hari ininya sama atau paling dekat.</p>
    <div className="grid gap-3 sm:grid-cols-2">{([[false, 'Biasa'], [true, 'Dataran tinggi']] as const).map(([value, label]) =>
      <label key={label} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-input px-3 py-2 text-sm has-checked:border-primary">
        <input type="radio" name="mizwala.highland" className="size-5" aria-describedby="highland-help" checked={config.options.highland === value} onChange={() => onChange(value)} />
        <span>{label}<span className="block text-xs text-muted-foreground">Maghrib hari ini <strong className="tabular-nums">{maghrib(value)}</strong></span></span>
      </label>)}</div>
  </fieldset>
}

function Preview({ config, calendar, schedule }: { config: PrayerConfig; calendar?: Calendar; schedule?: Schedule }) {
  const today = mosqueDate(Date.now(), config.place.utcOffsetMin)
  const manual = manualDay(schedule?.rows.find(row => row.date === isoDate(today)))
  const times = useMemo(() => dayTimes(today, config.place, config.options, manual), [JSON.stringify([today, config, manual])]) // eslint-disable-line react-hooks/exhaustive-deps
  const hijri = hijriDate(today, config.hijriCorrection, calendar?.monthStarts)
  const holiday = holidayOn(hijri)
  const shown = PRAYER_ORDER.filter(key => (key !== 'imsak' || config.showImsak) && (key !== 'terbit' || config.showTerbit))
  return <aside aria-label="Pratinjau jadwal hari ini" className="h-fit rounded-xl bg-[#14201C] p-5 text-[#F3EDE0]">
    <p className="text-xs font-semibold tracking-widest text-[#D4A64A]">PRATINJAU HARI INI · {config.zoneLabel}</p>
    <p className="mt-2 text-sm text-[#D9D2C1]">{isoDate(today)} · {hijriLabel(hijri)}{holiday && <> · <strong>{holiday}</strong></>}</p>
    <dl className="mt-4 space-y-1">{shown.map(key =>
      <div key={key} className="flex justify-between rounded-md px-3 py-1.5 text-lg tabular-nums odd:bg-white/5"><dt>{PRAYER_LABELS[key]}</dt><dd>{hhmm(times[key])}</dd></div>)}</dl>
    <p className="mt-3 text-xs text-[#D9D2C1]">{manual ? 'Hari ini memakai jadwal manual (CSV).' : 'Dihitung dengan cara yang sama seperti di TV.'}</p>
  </aside>
}
