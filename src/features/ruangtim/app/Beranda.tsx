/** @jsxImportSource react */
// Beranda: "Perlu perhatianmu", one list of what needs me (SPEC "Beranda"). Its sources come with each phase: phase 1
// has overdue work and work due today; the owner also sees the setup checklist.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Building2, CalendarClock, CheckCircle2, Circle, CircleCheckBig, LayoutGrid, PartyPopper, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { updatePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { can } from '../access'
import { TIME_ZONES, type Me } from '../contract'
import { TEMPLATES, WORK_STYLES, type MyWork, type WorkStyle } from '../contract-tasks'
import { DueBadge } from './board/CardTile'
import { dayKey, greeting } from './format'
import { InviteDialog } from './InviteDialog'
import { refreshMe, useMe, usePrefs } from './me'
import { act, useMyWork } from './tasks'

function CompanyForm({ me, onDone }: { me: Me; onDone: () => void }) {
  const client = useQueryClient()
  const [name, setName] = useState(me.company.configured ? me.company.name : '')
  const [timeZone, setTimeZone] = useState(me.company.timeZone)
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request('/api/admin/ruangtim/company', 'POST', { name, timeZone })
      updatePublicSettings({ 'site.title': name.trim() })
      await refreshMe(client)
      toast.success('Profil perusahaan disimpan.')
      onDone()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
    <div className="space-y-1.5"><Label htmlFor="company-name">Nama perusahaan</Label><Input id="company-name" value={name} onChange={event => setName(event.target.value)} required maxLength={80} placeholder="CV Maju Bersama" autoFocus /></div>
    <div className="space-y-1.5"><Label htmlFor="company-tz">Zona waktu</Label>
      <Select value={timeZone} onValueChange={setTimeZone}><SelectTrigger id="company-tz" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{TIME_ZONES.map(zone => <SelectItem key={zone.value} value={zone.value}>{zone.label}</SelectItem>)}</SelectContent></Select>
    </div>
    <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
  </form>
}

/** "Tim kamu kerja seperti apa?": one room per choice, with its board and two example cards. */
function WorkStylesForm({ onDone }: { onDone: () => void }) {
  const client = useQueryClient()
  const [styles, setStyles] = useState<WorkStyle[]>(['divisions'])
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const made = await act<{ roomIds: number[] }>('/api/admin/ruangtim/work-styles', 'POST', { styles })
    setBusy(false)
    if (!made) return
    await refreshMe(client)
    toast.success(made.roomIds.length ? `${made.roomIds.length} ruang dibuat, lengkap dengan papan tugasnya.` : 'Ruangnya sudah ada.')
    onDone()
  }
  return <form onSubmit={submit} className="space-y-3">
    <p className="text-sm font-medium">Tim kamu kerja seperti apa? <span className="font-normal text-muted-foreground">Pilih satu atau lebih.</span></p>
    <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(WORK_STYLES) as WorkStyle[]).map(style => <label key={style} className="flex items-start gap-2 rounded-md border p-3 text-sm">
      <Checkbox className="mt-0.5" checked={styles.includes(style)} onCheckedChange={on => setStyles(current => on ? [...current, style] : current.filter(s => s !== style))} />
      <span><span className="block font-medium">{WORK_STYLES[style].label}</span><span className="text-xs text-muted-foreground">Ruang "{WORK_STYLES[style].room}" · {TEMPLATES[WORK_STYLES[style].template].label}</span></span>
    </label>)}</div>
    <div className="flex gap-2"><Button type="submit" disabled={!styles.length || busy}>{busy ? 'Membuat…' : 'Buat ruang'}</Button><Button type="button" variant="ghost" onClick={onDone}>Nanti saja</Button></div>
  </form>
}

/** The Super User's first steps; each can be done later, and the card can be closed. */
function SetupChecklist({ me }: { me: Me }) {
  const save = usePrefs()
  const hasRooms = me.rooms.some(room => room.kind !== 'hq')
  const [step, setStep] = useState<'company' | 'styles' | null>(!me.company.configured ? 'company' : !hasRooms ? 'styles' : null)
  const [inviting, setInviting] = useState(false)
  const steps = [
    { done: me.company.configured, label: 'Isi nama perusahaan dan zona waktu' },
    { done: hasRooms, label: 'Pilih cara kerja tim' },
    { done: me.company.people > 1, label: 'Undang tim' },
  ]
  return <Card className="relative">
    <Button variant="ghost" size="icon" className="absolute top-3 right-3" aria-label="Tutup daftar persiapan" onClick={() => void save({ setupDismissed: true })}><X /></Button>
    <CardHeader className="pr-14"><CardTitle>Siapkan ruang kerja</CardTitle><CardDescription>Tiga langkah singkat. Semuanya bisa diubah nanti.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <ol className="space-y-2">{steps.map(item => <li key={item.label} className="flex items-center gap-2 text-sm">
        {item.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}
        <span className={item.done ? 'text-muted-foreground line-through' : ''}>{item.label}</span>
      </li>)}</ol>
      {step === 'company' && <CompanyForm me={me} onDone={() => setStep(hasRooms ? null : 'styles')} />}
      {step === 'styles' && <WorkStylesForm onDone={() => setStep(null)} />}
      {step === null && <div className="flex flex-wrap gap-2">
        <Button onClick={() => setInviting(true)}><UserPlus />Undang tim</Button>
        {!hasRooms && <Button variant="outline" onClick={() => setStep('styles')}><LayoutGrid />Pilih cara kerja tim</Button>}
        <Button variant="outline" onClick={() => setStep('company')}><Building2 />Ubah profil perusahaan</Button>
      </div>}
    </CardContent>
    <InviteDialog me={me} open={inviting} onOpenChange={setInviting} />
  </Card>
}

type Line = { key: string; icon: typeof AlertTriangle; tone: string; title: string; detail: string; to: string }

/** "Perlu perhatianmu": one line per source that needs me (phase 1: overdue work and work due today). */
function attentionLines(work: MyWork, timeZone: string, now = Date.now()): Line[] {
  const today = dayKey(now, timeZone)
  const rows = [
    ...work.cards.map(card => ({ name: card.name, dueAt: card.dueAt, to: `/app/ruang/${card.roomId}/tugas?kartu=${card.id}` })),
    ...work.items.map(item => ({ name: item.name, dueAt: item.dueAt, to: `/app/ruang/${item.roomId}/tugas?kartu=${item.cardId}` })),
  ]
  const overdue = rows.filter(row => row.dueAt !== null && row.dueAt < now)
  const dueToday = rows.filter(row => row.dueAt !== null && row.dueAt >= now && dayKey(row.dueAt, timeZone) === today)
  const line = (key: string, list: typeof rows, icon: Line['icon'], tone: string, title: string): Line[] => list.length ? [{
    key, icon, tone, title, detail: list.slice(0, 3).map(row => row.name).join(' · ') + (list.length > 3 ? ` · +${list.length - 3}` : ''),
    to: list.length === 1 ? list[0]!.to : '/app/tugas-saya',
  }] : []
  return [
    ...line('overdue', overdue, AlertTriangle, 'text-destructive', `${overdue.length} tugas terlambat`),
    ...line('today', dueToday, CalendarClock, 'text-amber-600', `${dueToday.length} tugas tenggat hari ini`),
  ]
}

function Attention({ me }: { me: Me }) {
  const { data: work } = useMyWork()
  if (!work) return <div className="h-24" role="status" aria-label="Memuat" />
  const lines = attentionLines(work, me.company.timeZone)
  if (!lines.length) {
    const next = work.cards.filter(card => card.dueAt !== null).slice(0, 3)
    return <div className="space-y-4">
      <EmptyState icon={PartyPopper} title="Semua beres 🎉" description={next.length ? 'Tidak ada yang terlambat atau tenggat hari ini. Berikutnya:' : 'Tidak ada yang terlambat atau tenggat hari ini.'} />
      {next.length > 0 && <ul className="divide-y rounded-lg border">{next.map(card => <li key={card.id}>
        <Link to={`/app/ruang/${card.roomId}/tugas?kartu=${card.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent/50">
          <span className="min-w-0 flex-1 truncate">{card.name} <span className="text-muted-foreground">· {card.roomName}</span></span>
          <DueBadge dueAt={card.dueAt} open timeZone={me.company.timeZone} />
        </Link>
      </li>)}</ul>}
    </div>
  }
  return <ul className="divide-y rounded-lg border">{lines.map(line => <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3 sm:flex-nowrap">
    <line.icon className={cn('size-5 shrink-0', line.tone)} />
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium">{line.title}</p>
      <p className="truncate text-sm text-muted-foreground">{line.detail}</p>
    </div>
    <Button asChild size="sm" variant="outline"><Link to={line.to}>Buka</Link></Button>
  </li>)}</ul>
}

export default function Beranda() {
  const { data: me } = useMe()
  if (!me) return null
  const firstName = me.fullName.split(' ')[0]
  const showSetup = can(me.role, 'company.settings') && !me.prefs.setupDismissed
  return <div className="mx-auto max-w-3xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{greeting(me.company.timeZone)}, {firstName}</h1>
      <p className="text-sm text-muted-foreground">Perlu perhatianmu</p>
    </div>
    {showSetup && <SetupChecklist me={me} />}
    <Attention me={me} />
    <div className="flex flex-wrap gap-2 text-sm">
      <Button asChild variant="outline" size="sm"><Link to="/app/tugas-saya"><CircleCheckBig />Tugas saya</Link></Button>
      <Button asChild variant="outline" size="sm"><Link to="/app/ruang"><LayoutGrid />Semua ruang</Link></Button>
    </div>
  </div>
}
