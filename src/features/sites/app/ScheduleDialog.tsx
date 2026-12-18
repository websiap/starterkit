/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { isTimeZone, SCHEDULE_LIMITS, WEEKDAYS, type Schedule, type ScheduleInput, type Site } from '@/features/sites/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { selectClass } from './format'

// SPEC section 10: Tambah jadwal and Ubah jadwal, one form for both. A schedule keeps its own time zone; a new one starts
// with the browser's.

// The week as it is read here, from Monday; the value is the contract's weekday (0 = Sunday).
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const ZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
const byName = (a: string, b: string) => a.localeCompare(b)

/** What the API takes of a schedule: the fields a person sets, without what the dashboard works out. */
export const inputOf = ({ name, site, tag, weekday, hour, time_zone, plugins, themes, core, enabled }: Schedule): ScheduleInput =>
  ({ name, site, tag, weekday, hour, time_zone, plugins, themes, core, enabled })

/** `schedule` is the one being changed; none makes a new one. `onDone` runs once it is saved. */
export function ScheduleDialog({ schedule, onClose, onDone }: { schedule?: Schedule; onClose: () => void; onDone: (message: string) => void }) {
  const { data: sites = [] } = useQuery<Site[]>({ queryKey: ['/api/sites'] })
  // "site:<id>" or "tag:<name>": one list, since a schedule has exactly one of the two.
  const [target, setTarget] = useState(!schedule ? '' : schedule.site !== null ? `site:${schedule.site}` : `tag:${schedule.tag}`)
  const [weekday, setWeekday] = useState(schedule?.weekday ?? 0)
  const [hour, setHour] = useState(schedule?.hour ?? 3)
  const [zone, setZone] = useState(schedule?.time_zone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'))
  const [what, setWhat] = useState({ plugins: schedule?.plugins ?? true, themes: schedule?.themes ?? true, core: schedule?.core ?? true })
  // A tag whose sites are all gone stays in the list while a schedule points at it.
  const tags = [...new Set([...sites.flatMap(site => site.tags), ...(schedule?.tag ? [schedule.tag] : [])])].sort(byName)
  const zoneKnown = isTimeZone(zone.trim())
  const pick = (key: keyof typeof what) => (value: boolean | 'indeterminate') => setWhat(old => ({ ...old, [key]: value === true }))

  return <FormDialog title={schedule ? 'Ubah jadwal' : 'Tambah jadwal'} submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    description="Setiap minggu pada hari dan jam ini, Jagawp memperbarui apa yang ditawarkan sinkronisasi terakhir, lalu mengirim hasilnya sebagai peringatan."
    canSubmit={!!target && zoneKnown && (what.plugins || what.themes || what.core)}
    onSubmit={async (data) => {
      const [kind, ...rest] = target.split(':')
      const value = rest.join(':')
      const body: ScheduleInput = {
        name: String(data.get('name') ?? '').trim(), site: kind === 'site' ? Number(value) : null, tag: kind === 'tag' ? value : null,
        weekday, hour, time_zone: zone.trim(), ...what, enabled: schedule?.enabled ?? true,
      }
      if (schedule) await request(`/api/schedules/${schedule.id}`, 'PUT', body)
      else await request('/api/schedules', 'POST', body)
      onDone(schedule ? 'Jadwal disimpan.' : 'Jadwal ditambahkan.')
    }}>
    <div className="grid gap-2">
      <Label htmlFor="schedule-name">Nama jadwal</Label>
      <Input id="schedule-name" name="name" required maxLength={SCHEDULE_LIMITS.name} defaultValue={schedule?.name} placeholder="mis. Pembaruan malam klien" autoComplete="off" autoFocus />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="schedule-target">Berlaku untuk</Label>
      <select id="schedule-target" className={`${selectClass} w-full`} value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value="" disabled>Pilih situs atau tag</option>
        <optgroup label="Satu situs">{[...sites].sort((a, b) => byName(a.name, b.name)).map(site => <option key={site.id} value={`site:${site.id}`}>{site.name}</option>)}</optgroup>
        {tags.length > 0 && <optgroup label="Semua situs dengan tag">
          {tags.map(tag => <option key={tag} value={`tag:${tag}`}>{tag} ({sites.filter(site => site.tags.includes(tag)).length} situs)</option>)}
        </optgroup>}
      </select>
    </div>
    <div className="grid grid-cols-2 gap-3">
      <div className="grid gap-2">
        <Label htmlFor="schedule-day">Hari</Label>
        <select id="schedule-day" className={selectClass} value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>
          {WEEK.map(day => <option key={day} value={day}>{WEEKDAYS[day]}</option>)}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="schedule-hour">Jam</Label>
        <select id="schedule-hour" className={selectClass} value={hour} onChange={(event) => setHour(Number(event.target.value))}>
          {HOURS.map(value => <option key={value} value={value}>{String(value).padStart(2, '0')}:00</option>)}
        </select>
      </div>
    </div>
    <div className="grid gap-2">
      <Label htmlFor="schedule-zone">Zona waktu</Label>
      <Input id="schedule-zone" list="schedule-zones" value={zone} maxLength={SCHEDULE_LIMITS.zone} autoComplete="off" aria-invalid={!zoneKnown}
        aria-describedby="schedule-zone-help" onChange={(event) => setZone(event.target.value)} />
      <datalist id="schedule-zones">{ZONES.map(name => <option key={name} value={name} />)}</datalist>
      <p id="schedule-zone-help" className={zoneKnown ? 'text-xs text-muted-foreground' : 'text-xs text-destructive'}>
        {zoneKnown ? 'Hari dan jam di atas mengikuti jam di zona waktu ini.' : 'Zona waktu tidak dikenal. Contoh: Asia/Jakarta, Asia/Makassar, Asia/Jayapura.'}
      </p>
    </div>
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">Yang diperbarui</legend>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={what.plugins} onCheckedChange={pick('plugins')} />Plugin</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={what.themes} onCheckedChange={pick('themes')} />Tema</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={what.core} onCheckedChange={pick('core')} />WordPress, hanya rilis minor (mis. 6.8.1 ke 6.8.2)</label>
      <p className="text-xs text-muted-foreground">
        Pembaruan yang diabaikan dilewati; terjemahan dan Connector Jagawp tidak ikut. Beranda tiap situs diperiksa sebelum dan sesudah setiap item;
        bila beranda yang tadinya normal menjadi error, sisa pembaruan situs itu dibatalkan.
      </p>
    </fieldset>
    <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>Jagawp belum membuat backup (fitur backup datang di versi 0.5). Pastikan plugin backup di situs sudah berjalan.</span>
    </div>
  </FormDialog>
}
