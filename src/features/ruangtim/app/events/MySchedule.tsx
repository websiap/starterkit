/** @jsxImportSource react */
// Jadwal Saya (/app/jadwal): my events across rooms (those I take part in or made), as an agenda or a month, and the
// private calendar feed for Google or Apple Calendar (the link is shown once when made; a new one replaces it).
import { lazy, Suspense, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, CalendarPlus, Copy, Link2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import type { Me } from '../../contract'
import { addDays, dateFormat, dayKey, dayStart } from '../format'
import { useMe } from '../me'
import { act } from '../tasks'
import { CALENDAR_FEED, monthGrid, monthOf, rangeOfDays, useCalendarFeed, useEvents } from '../schedule'
import { Agenda, MonthGrid, MonthNav } from './Calendar'

const EventDialog = lazy(() => import('./EventDialog'))

function CalendarFeed({ me }: { me: Me }) {
  const { data: feed } = useCalendarFeed()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState<'make' | 'remove' | null>(null)
  const pending = useRef(false)
  async function make() {
    if (pending.current) return
    pending.current = true
    setBusy('make')
    const made = await act<{ url: string }>(CALENDAR_FEED, 'POST')
    pending.current = false
    setBusy(null)
    if (made) setUrl(made.url)
  }
  async function remove() {
    if (pending.current) return
    pending.current = true
    setBusy('remove')
    if (await act(CALENDAR_FEED, 'DELETE', undefined, 'Langganan kalender dimatikan.')) setUrl(null)
    pending.current = false
    setBusy(null)
  }
  async function copy() {
    if (!url) return
    try { await navigator.clipboard.writeText(url); toast.success('Tautan disalin.') } catch { toast.error('Salin manual dari kotak di atas.') }
  }
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base"><Link2 className="size-4" />Langganan kalender</CardTitle>
      <CardDescription>Tampilkan jadwalmu di Google Calendar atau Kalender iPhone. Tautan ini rahasia: siapa pun yang memegangnya bisa melihat jadwalmu.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {url ? <div className="space-y-2">
        <div className="flex gap-2"><Input readOnly value={url} onFocus={event => event.target.select()} aria-label="Tautan kalender" /><Button variant="outline" onClick={() => void copy()}><Copy />Salin</Button></div>
        <p className="text-xs text-muted-foreground">Di Google Calendar: Kalender lain → + → Dari URL, lalu tempel tautannya. Tautan hanya ditampilkan sekali.</p>
      </div>
        : feed?.active ? <p className="text-sm text-muted-foreground">Tautan dibuat {dateFormat(me.company.timeZone).format(feed.createdAt!)}. Buat tautan baru jika tautan lama hilang atau tersebar; yang lama langsung berhenti.</p>
        : <p className="text-sm text-muted-foreground">Belum ada tautan.</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void make()} disabled={busy !== null}><CalendarPlus />{busy === 'make' ? 'Membuat…' : feed?.active || url ? 'Buat tautan baru' : 'Buat tautan'}</Button>
        {(feed?.active || url) && <Button variant="ghost" disabled={busy !== null} onClick={() => void remove()}>{busy === 'remove' ? 'Mematikan…' : 'Matikan'}</Button>}
      </div>
    </CardContent>
  </Card>
}

function Schedule({ me }: { me: Me }) {
  const timeZone = me.company.timeZone
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'bulan' ? 'bulan' : 'agenda'
  const today = dayKey(Date.now(), timeZone)
  const month = /^\d{4}-\d{2}$/.test(params.get('bulan') ?? '') ? params.get('bulan')! : monthOf(Date.now(), timeZone)
  const [creating, setCreating] = useState(false)
  const range = view === 'bulan' ? rangeOfDays(monthGrid(month), timeZone) : { from: dayStart(today, timeZone), to: dayStart(addDays(today, 30), timeZone) }
  const { data: items } = useEvents(null, range.from, range.to)
  const set = (changes: Record<string, string>) => setParams(current => { const next = new URLSearchParams(current); for (const [key, value] of Object.entries(changes)) next.set(key, value); return next }, { replace: true })
  return <div className="space-y-6">
    <PageHeader title="Jadwal Saya" description="Acara yang kamu ikuti dari semua ruang." actions={<Button onClick={() => setCreating(true)}><Plus />Buat jadwal</Button>} />
    <Tabs value={view} onValueChange={value => set({ view: value })}>
      <TabsList><TabsTrigger value="agenda">30 hari ke depan</TabsTrigger><TabsTrigger value="bulan">Bulan</TabsTrigger></TabsList>
    </Tabs>
    {view === 'bulan' && <MonthNav month={month} today={today} onMonth={value => set({ bulan: value })} />}
    {!items ? <div className="h-40" role="status" aria-label="Memuat" />
      : view === 'bulan' ? <MonthGrid month={month} items={items} timeZone={timeZone} today={today} showRoom />
      : items.length ? <Agenda items={items} timeZone={timeZone} showRoom empty="" />
      : <EmptyState icon={CalendarDays} title="Tidak ada jadwal 30 hari ke depan" description="Jadwal yang mengundangmu muncul di sini." />}
    <CalendarFeed me={me} />
    {creating && <Suspense fallback={null}><EventDialog me={me} open onOpenChange={setCreating} /></Suspense>}
  </div>
}

export default function MySchedule() {
  const { data: me } = useMe()
  return me ? <Schedule me={me} /> : null
}
