/** @jsxImportSource react */
// Saya: my profile, and on phones the pages the bottom navigation has no room for.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Activity, BarChart3, Bell, Calendar, ChevronRight, CircleCheckBig, KeyRound, Settings, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { can, ROLE_LABELS } from '../access'
import { LIMITS, NOTIFICATION_KINDS, type Me, type NotificationKind } from '../contract'
import { NOTIFICATION_LABELS } from '../contract-comm'
import { refreshMe, useMe, usePrefs } from './me'
import { PersonAvatar } from './people'

function ProfileForm({ me }: { me: Me }) {
  const client = useQueryClient()
  const [fullName, setFullName] = useState(me.fullName)
  const [status, setStatus] = useState(me.status)
  const [busy, setBusy] = useState(false)
  const dirty = fullName !== me.fullName || status !== me.status
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request('/api/ruangtim/me', 'PATCH', { fullName, status }); await refreshMe(client); toast.success('Profil disimpan.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="space-y-4">
    <div className="space-y-1.5"><Label htmlFor="full-name">Nama lengkap</Label><Input id="full-name" value={fullName} onChange={event => setFullName(event.target.value)} required maxLength={LIMITS.fullName} autoComplete="name" /></div>
    <div className="space-y-1.5"><Label htmlFor="status">Status</Label><Input id="status" value={status} onChange={event => setStatus(event.target.value)} maxLength={LIMITS.status} placeholder="Cuti sampai Senin" />
      <p className="text-xs text-muted-foreground">Tampil di samping namamu. Kosongkan jika tidak perlu.</p></div>
    <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
  </form>
}

/** Notifikasi: each kind on or off (in-app; Web Push comes in phase 5). */
function NotificationPrefs({ me }: { me: Me }) {
  const save = usePrefs()
  async function toggle(kind: NotificationKind, on: boolean) {
    const muted = on ? me.prefs.muted.filter(item => item !== kind) : [...me.prefs.muted, kind]
    try { await save({ muted }) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
  }
  return <ul className="space-y-3">{NOTIFICATION_KINDS.map(kind => <li key={kind} className="flex items-center justify-between gap-3">
    <Label htmlFor={`notif-${kind}`} className="font-normal">{NOTIFICATION_LABELS[kind]}</Label>
    <Switch id={`notif-${kind}`} checked={!me.prefs.muted.includes(kind)} onCheckedChange={on => void toggle(kind, on)} />
  </li>)}</ul>
}

function Row({ to, href, icon: Icon, label }: { to?: string; href?: string; icon: typeof Users; label: string }) {
  const content = <><Icon className="size-4 text-muted-foreground" /><span className="flex-1">{label}</span><ChevronRight className="size-4 text-muted-foreground" /></>
  const className = 'flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent/50'
  return <li>{to ? <Link to={to} className={className}>{content}</Link> : <a href={href} className={className}>{content}</a>}</li>
}

export default function Saya() {
  const { data: me } = useMe()
  if (!me) return null
  return <div className="mx-auto max-w-2xl space-y-6">
    <PageHeader title="Saya" description={`${ROLE_LABELS[me.role]} di ${me.company.name}`} />
    <Card>
      <CardHeader className="flex-row items-center gap-3"><PersonAvatar id={me.id} name={me.fullName} className="size-12" /><div><CardTitle>{me.fullName}</CardTitle><p className="text-sm text-muted-foreground">{me.email}</p></div></CardHeader>
      <CardContent><ProfileForm me={me} /></CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Notifikasi</CardTitle></CardHeader>
      <CardContent><NotificationPrefs me={me} /></CardContent>
    </Card>
    <Card className="py-0"><ul className="divide-y">
      <Row to="/app/notifikasi" icon={Bell} label="Semua notifikasi" />
      <Row to="/app/tugas-saya" icon={CircleCheckBig} label="Tugas Saya" />
      <Row to="/app/jadwal" icon={Calendar} label="Jadwal Saya" />
      {can(me.role, 'report.others')
        ? <><Row to="/app/laporan" icon={BarChart3} label="Laporan Kinerja" /><Row to="/app/aktivitas" icon={Activity} label="Aktivitas" /></>
        : <Row to="/app/laporan" icon={BarChart3} label="Rapor saya" />}
      <Row href="/password" icon={KeyRound} label="Ganti kata sandi" />
    </ul></Card>
    {can(me.role, 'members.manage') && <Card className="py-0"><ul className="divide-y">
      <li className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">Pengelolaan</li>
      <Row href="/admin/anggota" icon={Users} label="Anggota" />
      <Row href="/admin/settings" icon={Settings} label="Pengaturan" />
    </ul></Card>}
  </div>
}
