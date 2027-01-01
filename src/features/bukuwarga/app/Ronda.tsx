/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, ClipboardCheck, Copy, ListChecks, Moon, Pencil, Plus, Send, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import type { ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { ATTENDANCE_LABEL, WEEKDAYS, addDays, dayDate, dayName, rondaMessage, type Attendance, type RondaGroup, type RondaMember, type RondaNight } from '../contract'
import { ErrorBox, Field, Line, Lines, Load, Section, copyText, openWa, shareWa } from './bits'
import { useMe } from './me'
import { HousePicker } from './pay'

const URL_RONDA = '/api/bukuwarga/ronda'
type Asking = { kind: 'edit' | 'delete' | 'remind' | 'attend'; group: RondaGroup } | { kind: 'new' }

export default function Ronda() {
  const { can, today } = useMe()
  const [asking, setAsking] = useState<Asking | null>(null)
  const edit = can('ronda'), close = () => setAsking(null), add = edit && <Button onClick={() => setAsking({ kind: 'new' })}><Plus />Tambah kelompok</Button>
  const group = asking && asking.kind !== 'new' ? asking.group : null
  return <div className="space-y-6">
    <PageHeader title="Ronda" description="Kelompok jaga per malam. Kehadiran hanya direkap, tanpa denda." actions={<><Button asChild variant="outline"><Link to="/app/ronda/rekap"><ListChecks />Rekap</Link></Button>{add}</>} />
    <Load<{ groups: RondaGroup[] }> url={URL_RONDA}>{({ groups }) => groups.length === 0 ? <EmptyState icon={Moon} title="Belum ada kelompok ronda." description="Buat satu kelompok untuk setiap malam jaga, lalu masukkan anggotanya dari daftar rumah." action={add} />
      : <div className="grid items-start gap-6 lg:grid-cols-2">{groups.map(row => <Section key={row.id} title={<span className="flex flex-wrap items-center gap-2">{row.name}{row.next === today && <Badge>Malam ini</Badge>}</span>} description={`Setiap ${dayName(row.weekday)}. Berikutnya ${dayDate(row.next)}.`}
        actions={<>
          <Button size="sm" variant="outline" disabled={!row.members.length} onClick={() => setAsking({ kind: 'remind', group: row })}><BellRing />Ingatkan</Button>
          {edit && <><Button size="sm" disabled={!row.members.length} onClick={() => setAsking({ kind: 'attend', group: row })}><ClipboardCheck />Kehadiran</Button>
            <RowActions label={`Aksi untuk ${row.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setAsking({ kind: 'edit', group: row }) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setAsking({ kind: 'delete', group: row }) }]} /></>}</>}>
        <Lines count={row.members.length} empty="Belum ada anggota.">{row.members.map(member => <Line key={member.id} title={member.personName} note={`Rumah ${member.houseNumber}`} />)}</Lines>
      </Section>)}</div>}</Load>
    {(asking?.kind === 'new' || asking?.kind === 'edit') && <GroupForm group={group} onClose={close} />}
    {asking?.kind === 'remind' && <Remind group={asking.group} onClose={close} />}
    {asking?.kind === 'attend' && <Attend group={asking.group} today={today} onClose={close} />}
    <ConfirmDialog open={asking?.kind === 'delete'} onOpenChange={open => { if (!open) close() }} destructive title={`Hapus ${group?.name}?`} description="Kehadiran yang sudah dicatat tetap ada di rekap." confirmLabel="Hapus" onConfirm={() => request(`${URL_RONDA}/${group!.id}`, 'DELETE')} />
  </div>
}

/** The nights of one house, on its page. */
export const HouseRonda = ({ house }: { house: number }) => <Load<{ groups: RondaGroup[] }> url={URL_RONDA}>{({ groups }) => {
  const own = groups.flatMap(group => group.members.filter(member => member.houseId === house).map(member => ({ group, member })))
  return own.length === 0 ? null : <Section title="Ronda"><Lines count={own.length} empty="">{own.map(({ group, member }) => <Line key={member.id} title={`${group.name}, setiap ${dayName(group.weekday)}`} note={`${member.personName}. Berikutnya ${dayDate(group.next)}.`} />)}</Lines></Section>
}}</Load>

type Draft = Pick<RondaMember, 'houseId' | 'houseNumber' | 'personName'> & { key: string; id?: number }

function GroupForm({ group, onClose }: { group: RondaGroup | null; onClose: () => void }) {
  const [name, setName] = useState(group?.name ?? '')
  const [weekday, setWeekday] = useState(group?.weekday ?? 6)
  const [members, setMembers] = useState<Draft[]>(() => group?.members.map(({ id, houseId, houseNumber, personName }) => ({ key: String(id), id, houseId, houseNumber, personName })) ?? [])
  const [changed, setChanged] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const update = (next: Draft[]) => { setMembers(next); setChanged(true) }
  function pick(option: ComboboxOption | null) {
    if (!option) return
    const [houseNumber = '', ...head] = option.label.split(' · ')
    update([...members, { key: crypto.randomUUID(), houseId: Number(option.value), houseNumber, personName: head.join(' · ') }])
  }
  async function save() {
    setBusy(true); setError('')
    try { await request(group ? `${URL_RONDA}/${group.id}` : URL_RONDA, group ? 'PUT' : 'POST', { name, weekday, members: members.map(({ id, houseId, personName }) => ({ id, houseId, personName })) }); toast.success('Kelompok disimpan.'); onClose() }
    catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={group ? `Ubah ${group.name}` : 'Tambah kelompok'} dirty={changed || name !== (group?.name ?? '')} busy={busy} onSubmit={() => void save()}>
    <ErrorBox message={error} />
    <div className="grid grid-cols-2 gap-4">
      <Field label="Nama kelompok" htmlFor="group-name"><Input id="group-name" required maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="Misalnya: Regu Mawar" /></Field>
      <Field label="Malam" htmlFor="group-day"><NativeSelect id="group-day" value={weekday} onChange={e => { setWeekday(Number(e.target.value)); setChanged(true) }}>{WEEKDAYS.map(day => <option key={day} value={day}>{dayName(day)}</option>)}</NativeSelect></Field>
    </div>
    <Field label="Tambah anggota dari rumah" htmlFor="group-house"><HousePicker id="group-house" value={null} onChange={pick} /></Field>
    {members.length > 0 && <ul className="divide-y rounded-md border">{members.map(member => <li key={member.key} className="flex items-center gap-2 px-3 py-2">
      <span className="w-16 shrink-0 break-words text-sm font-medium">{member.houseNumber}</span>
      <Input aria-label={`Nama anggota dari rumah ${member.houseNumber}`} required maxLength={100} value={member.personName} onChange={e => update(members.map(row => row.key === member.key ? { ...row, personName: e.target.value } : row))} />
      <Button type="button" size="icon" variant="ghost" aria-label={`Keluarkan ${member.personName}`} onClick={() => update(members.filter(row => row.key !== member.key))}><X /></Button>
    </li>)}</ul>}
    <p className="text-xs text-muted-foreground">Nama kepala rumah terisi lebih dulu. Ganti bila yang jaga orang lain.</p>
  </FormSheet>
}

function Remind({ group, onClose }: { group: RondaGroup; onClose: () => void }) {
  const { me } = useMe()
  const community = me?.community.name ?? '', all = rondaMessage(group, community)
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="max-h-[90dvh] overflow-y-auto">
    <DialogHeader><DialogTitle>Ingatkan {group.name}</DialogTitle><DialogDescription>{dayDate(group.next)}. WhatsApp terbuka dengan pesan yang siap dikirim.</DialogDescription></DialogHeader>
    <div className="flex flex-wrap gap-2"><Button onClick={() => shareWa(all)}><Send />Kirim ke grup</Button><Button variant="outline" onClick={() => copyText(all, 'Teks disalin.')}><Copy />Salin teks</Button></div>
    <ul className="divide-y">{group.members.map(member => <Line key={member.id} title={member.personName} note={member.phone ? `Rumah ${member.houseNumber}` : `Rumah ${member.houseNumber}, nomor WA belum diisi`}>
      <Button size="sm" variant="outline" disabled={!member.phone} aria-label={`Ingatkan ${member.personName} lewat WhatsApp`} onClick={() => openWa(member.phone, rondaMessage(group, community, member.personName))}><Send />WA</Button></Line>)}</ul>
  </DialogContent></Dialog>
}

function Attend({ group, today, onClose }: { group: RondaGroup; today: string; onClose: () => void }) {
  // The nights of the last twelve weeks: never a wrong weekday or a future date.
  const latest = group.next === today ? today : addDays(group.next, -7), nights = Array.from({ length: 12 }, (_, i) => addDays(latest, -7 * i))
  const [date, setDate] = useState(latest)
  return <Load<{ items: RondaNight[] }> key={date} url={`${URL_RONDA}/${group.id}/attendance?date=${date}`}>{({ items }) => <AttendForm group={group} date={date} items={items} onClose={onClose}
    picker={<Field label="Malam" htmlFor="night"><NativeSelect id="night" value={date} onChange={e => setDate(e.target.value)}>{nights.map(night => <option key={night} value={night}>{dayDate(night)}</option>)}</NativeSelect></Field>} />}</Load>
}
function AttendForm({ group, date, items, picker, onClose }: { group: RondaGroup; date: string; items: RondaNight[]; picker: React.ReactNode; onClose: () => void }) {
  const [start] = useState(() => Object.fromEntries(group.members.map(member => { const old = items.find(row => row.memberId === member.id); return [member.id, { status: old?.status ?? null, note: old?.note ?? '' }] })))
  const [rows, setRows] = useState<Record<number, { status: Attendance | null; note: string }>>(start)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setError('')
    try { await request(`${URL_RONDA}/${group.id}/attendance`, 'PUT', { date, items: group.members.map(member => ({ memberId: member.id, ...rows[member.id] })) }); toast.success('Kehadiran tersimpan.'); onClose() }
    catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={`Kehadiran ${group.name}`} dirty={JSON.stringify(rows) !== JSON.stringify(start)} busy={busy} onSubmit={() => void save()}>
    <ErrorBox message={error} />
    {picker}
    <Button type="button" size="sm" variant="outline" onClick={() => setRows(Object.fromEntries(group.members.map(member => [member.id, { ...rows[member.id]!, status: rows[member.id]!.status ?? 'hadir' }])))}>Sisanya hadir</Button>
    <ul className="divide-y rounded-md border">{group.members.map(member => {
      const row = rows[member.id]!, set = (patch: Partial<typeof row>) => setRows({ ...rows, [member.id]: { ...row, ...patch } })
      return <li key={member.id} className="space-y-2 px-3 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 text-sm"><span className="break-words font-medium">{member.personName}</span> <span className="text-muted-foreground">{member.houseNumber}</span></div>
          <div className="flex gap-1" role="group" aria-label={`Kehadiran ${member.personName}`}>{(Object.keys(ATTENDANCE_LABEL) as Attendance[]).map(status => <Button key={status} type="button" size="sm" variant={row.status === status ? (status === 'alpa' ? 'destructive' : 'default') : 'outline'} aria-pressed={row.status === status} onClick={() => set({ status: row.status === status ? null : status })}>{ATTENDANCE_LABEL[status]}</Button>)}</div></div>
        {(row.status === 'izin' || row.status === 'alpa' || row.note) && <Input aria-label={`Catatan untuk ${member.personName}`} maxLength={200} placeholder="Catatan (boleh kosong)" value={row.note} onChange={e => set({ note: e.target.value })} />}
      </li>
    })}</ul>
  </FormSheet>
}
