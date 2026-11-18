/** @jsxImportSource react */
// Beranda: "Perlu perhatianmu", one list of what needs me (SPEC "Beranda"). Its sources come with each phase; phase 0
// has the owner's setup card and the empty state.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Building2, CheckCircle2, Circle, LayoutGrid, PartyPopper, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { updatePublicSettings } from '@/ui/site'
import { can } from '../access'
import { TIME_ZONES, type Me } from '../contract'
import { greeting } from './format'
import { InviteDialog } from './InviteDialog'
import { refreshMe, useMe, usePrefs } from './me'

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

/** The Super User's first steps; each can be done later, and the card can be closed. */
function SetupChecklist({ me }: { me: Me }) {
  const save = usePrefs()
  const [editing, setEditing] = useState(!me.company.configured)
  const [inviting, setInviting] = useState(false)
  const steps = [
    { done: me.company.configured, label: 'Isi nama perusahaan dan zona waktu' },
    { done: me.company.people > 1, label: 'Undang tim' },
  ]
  return <Card className="relative">
    <Button variant="ghost" size="icon" className="absolute top-3 right-3" aria-label="Tutup daftar persiapan" onClick={() => void save({ setupDismissed: true })}><X /></Button>
    <CardHeader className="pr-14"><CardTitle>Siapkan ruang kerja</CardTitle><CardDescription>Dua langkah singkat. Semuanya bisa diubah nanti di Pengaturan.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <ol className="space-y-2">{steps.map(step => <li key={step.label} className="flex items-center gap-2 text-sm">
        {step.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}
        <span className={step.done ? 'text-muted-foreground line-through' : ''}>{step.label}</span>
      </li>)}</ol>
      {editing
        ? <CompanyForm me={me} onDone={() => setEditing(false)} />
        : <div className="flex flex-wrap gap-2">
          <Button onClick={() => setInviting(true)}><UserPlus />Undang tim</Button>
          <Button variant="outline" onClick={() => setEditing(true)}><Building2 />Ubah profil perusahaan</Button>
        </div>}
    </CardContent>
    <InviteDialog me={me} open={inviting} onOpenChange={setInviting} />
  </Card>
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
    <EmptyState icon={PartyPopper} title="Semua beres 🎉" description="Tugas yang terlambat, sebutan, pengumuman, dan pertanyaan rutin untukmu akan muncul di sini." />
    <div className="flex flex-wrap gap-2 text-sm">
      <Button asChild variant="outline" size="sm"><Link to="/app/ruang"><LayoutGrid />Semua ruang</Link></Button>
    </div>
  </div>
}
