/** @jsxImportSource react */
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { EVENT_CATEGORIES, LIMITS, type EventDetail } from '../contract'
import { TIMEZONES, type Timezone } from '../recurrence'
import { errorMessage } from './format'
import { FormDialog, UnsavedGuard, useChanged, useLeave } from './Unsaved'

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

/** Hi.Events' short create form: a name, when, and whether it repeats. The dashboard does the rest. */
export function CreateEventDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <UnsavedGuard><NewEvent onClose={() => onOpenChange(false)} /></UnsavedGuard> : null
}

function NewEvent({ onClose }: { onClose: () => void }) {
  const leave = useLeave()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [recurring, setRecurring] = useState(false)
  const [day, setDay] = useState(tomorrow)
  const [time, setTime] = useState('09:00')
  const [end, setEnd] = useState<{ day: string; time: string } | null>(null)
  const [timezone, setTimezone] = useState<Timezone>('Asia/Jakarta')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const dirty = useChanged([title, description ?? '', category ?? '', recurring, day, time, end, timezone])

  async function submit() {
    setBusy(true); setError('')
    try {
      const created = await request<EventDetail>('/api/admin/acara', 'POST', {
        title, description: description ?? '', category: category ?? '', kind: recurring ? 'recurring' : 'single', timezone,
        ...(recurring ? {} : { starts_at: `${day}T${time}`, ends_at: end ? `${end.day}T${end.time}` : undefined }),
      })
      toast.success('Acara dibuat sebagai draf.')
      await leave(`/app/acara/${created.id}`)
    } catch (failure) { setError(errorMessage(failure, 'Gagal membuat acara.')) }
    finally { setBusy(false) }
  }

  return <FormDialog className="sm:max-w-lg" title="Acara baru" description="Selanjutnya, tambahkan tiket dan atur halaman acara."
    dirty={dirty} busy={busy} submitLabel="Buat acara" onSubmit={submit} onClose={onClose}>
        <div className="space-y-2">
          <Label htmlFor="event-title">Nama acara</Label>
          <Input id="event-title" value={title} maxLength={LIMITS.title} required autoFocus placeholder="Beri nama acaramu" onChange={(e) => setTitle(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {description === null && <Button type="button" variant="outline" size="sm" onClick={() => setDescription('')}><Plus />Deskripsi</Button>}
            {category === null && <Button type="button" variant="outline" size="sm" onClick={() => setCategory('')}><Plus />Kategori</Button>}
          </div>
        </div>

        {description !== null && <div className="space-y-2">
          <div className="flex items-center justify-between"><Label htmlFor="event-description">Deskripsi</Label><RemoveButton label="Hapus deskripsi" onClick={() => setDescription(null)} /></div>
          <Textarea id="event-description" rows={3} value={description} maxLength={LIMITS.description} placeholder="Apa yang bisa diharapkan peserta?" onChange={(e) => setDescription(e.target.value)} />
        </div>}

        {category !== null && <div className="space-y-2">
          <div className="flex items-center justify-between"><Label>Kategori</Label><RemoveButton label="Hapus kategori" onClick={() => setCategory(null)} /></div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
            <SelectContent>{EVENT_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>}

        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <div><Label htmlFor="event-repeat">Ulangi</Label><p className="text-sm text-muted-foreground">{recurring ? 'Tanggal dan jadwal diatur setelah acara dibuat.' : 'Acara ini berlangsung sekali.'}</p></div>
            <Switch id="event-repeat" checked={recurring} onCheckedChange={setRecurring} />
          </div>
          {!recurring && <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="event-day">Tanggal mulai</Label><Input id="event-day" type="date" required value={day} onChange={(e) => setDay(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="event-time">Jam mulai</Label><Input id="event-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></div>
            {end ? <>
              <div className="space-y-2"><Label htmlFor="event-end-day">Tanggal selesai</Label><Input id="event-end-day" type="date" required value={end.day} onChange={(e) => setEnd({ ...end, day: e.target.value })} /></div>
              <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="event-end-time">Jam selesai</Label><RemoveButton label="Hapus waktu selesai" onClick={() => setEnd(null)} /></div><Input id="event-end-time" type="time" required value={end.time} onChange={(e) => setEnd({ ...end, time: e.target.value })} /></div>
            </> : <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setEnd({ day, time: `${String(Math.min(23, Number(time.slice(0, 2)) + 2)).padStart(2, '0')}:${time.slice(3)}` })}><Plus />Waktu selesai</Button>}
          </div>}
          <div className="space-y-2">
            <Label>Zona waktu</Label>
            <Select value={timezone} onValueChange={(v) => setTimezone(v as Timezone)}>
              <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(TIMEZONES) as Timezone[]).map((tz) => <SelectItem key={tz} value={tz}>{TIMEZONES[tz].label} ({tz.replace('Asia/', '')})</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>

        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
  </FormDialog>
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={label} onClick={onClick}><X /></Button>
}
