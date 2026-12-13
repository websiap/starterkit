/** @jsxImportSource react */
// Recording guests: arrival, exit, and a visit's detail. The admin's pages use the last two with their own `save`.
import { useState } from 'react'
import { toast } from './toast'
import { LogOut } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { FormSheet } from '@/ui/FormSheet'
import { GUEST_TYPES, checkGuest, type Guest, type GuestType } from '../contract'
import { dateTime, now, when } from './format'
import { newFile, newOp, write } from './live'
import { Choice, FormError, PeopleField, TimeField, message } from './parts'
import { PhotoPicker, PhotoStrip, usePhotos } from './photos'

export function ArrivalForm({ shiftId, onClose }: { shiftId: string; onClose: () => void }) {
  const [type, setType] = useState<GuestType>('guardian')
  const [name, setName] = useState('')
  const [people, setPeople] = useState(1)
  const [overnight, setOvernight] = useState(false)
  const [time, setTime] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = usePhotos()

  async function save() {
    const guest = checkGuest({ type, name, people, overnight, arrived_at: time ?? now(), note })
    if (typeof guest === 'string') return setError(guest)
    setBusy(true)
    try {
      const id = crypto.randomUUID()
      await write(newOp('guest.arrive', { id, shift_id: shiftId, ...guest }), picker.photos.map((photo) => newFile({ kind: 'photo', shift_id: shiftId, owner_type: 'visit', owner_id: id }, photo.blob, photo.thumb)))
      toast.success(`${guest.name} tercatat masuk`)
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title="Tamu masuk" dirty={name !== '' || note !== '' || picker.photos.length > 0} busy={busy || picker.busy} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}>
    <FormError>{error}</FormError>
    <Choice label="Jenis tamu" value={type} onChange={setType} disabled={busy} options={[{ value: 'guardian', label: 'Wali santri' }, { value: 'external', label: 'Pihak luar' }]} />
    <div className="space-y-2"><Label htmlFor="guest-name">Nama</Label><Input id="guest-name" className="h-11 text-base" maxLength={120} autoComplete="off" disabled={busy} value={name} onChange={(event) => setName(event.target.value)} placeholder={type === 'guardian' ? 'Contoh: Bpk. Hasan (wali Ahmad)' : 'Contoh: Petugas PLN'} /></div>
    <PeopleField id="guest-people" label="Jumlah orang" value={people} max={10_000} onChange={setPeople} disabled={busy} />
    <Choice label="Menginap?" value={overnight ? 'yes' : 'no'} onChange={(value) => setOvernight(value === 'yes')} disabled={busy} options={[{ value: 'no', label: 'Tidak' }, { value: 'yes', label: 'Menginap' }]} />
    <TimeField id="guest-time" label="Waktu datang" value={time} onChange={setTime} disabled={busy} />
    <div className="space-y-2"><Label htmlFor="guest-note">Keperluan <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input id="guest-note" className="h-11 text-base" maxLength={1000} autoComplete="off" disabled={busy} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Menjenguk, antar barang, dan lain-lain" /></div>
    <PhotoPicker picker={picker} disabled={busy} />
  </FormSheet>
}

export type ExitFields = { people: number; exited_at: number; note: string }
export function ExitForm({ guest, save, onClose }: { guest: Guest; save: (exit: ExitFields) => Promise<unknown>; onClose: () => void }) {
  const [people, setPeople] = useState(guest.remaining)
  const [time, setTime] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    const exited_at = time ?? now()
    if (exited_at < guest.arrived_at) return setError(`Waktu keluar tidak boleh sebelum waktu datang (${dateTime(guest.arrived_at)}).`)
    setBusy(true)
    try {
      await save({ people, exited_at, note })
      toast.success(`${guest.name}: ${people} orang tercatat keluar`)
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title={`Tamu keluar: ${guest.name}`} description={`${guest.remaining} orang masih di dalam, datang ${when(guest.arrived_at)}.`} dirty={note !== ''} busy={busy} onSubmit={() => void submit()} submitLabel={busy ? 'Menyimpan…' : people === guest.remaining ? 'Catat keluar semua' : `Catat ${people} keluar`}>
    <FormError>{error}</FormError>
    <PeopleField id="exit-people" label="Berapa orang keluar?" value={people} max={guest.remaining} onChange={setPeople} disabled={busy} />
    <TimeField id="exit-time" label="Waktu keluar" value={time} onChange={setTime} disabled={busy} />
    <div className="space-y-2"><Label htmlFor="exit-note">Catatan <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input id="exit-note" className="h-11 text-base" maxLength={1000} autoComplete="off" disabled={busy} value={note} onChange={(event) => setNote(event.target.value)} /></div>
  </FormSheet>
}

const by = (record: { officer?: string; shift_id: string | null }) => record.officer ? `, oleh ${record.officer}${record.shift_id === null ? ' (admin)' : ''}` : ''

/** A visit with its history. `onExit` and `setOvernight` are left out where it can only be read. */
export function GuestDetail({ guest, onClose, onExit, setOvernight }: { guest: Guest | null; onClose: () => void; onExit?: (guest: Guest) => void; setOvernight?: (guest: Guest, overnight: boolean) => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const inside = guest !== null && guest.remaining > 0
  async function toggle(current: Guest) {
    setBusy(true)
    try {
      await setOvernight?.(current, !current.overnight)
      toast.success(current.overnight ? 'Diubah: tidak menginap' : 'Diubah: menginap')
    } catch (reason) { toast.error(message(reason)) }
    setBusy(false)
  }
  const history = guest ? [
    { at: guest.arrived_at, text: `Datang, ${guest.people} orang${by(guest)}` },
    ...guest.exits.map((exit) => ({ at: exit.exited_at, text: `Keluar, ${exit.people} orang${by(exit)}${exit.note ? `. ${exit.note}` : ''}` })),
    ...guest.stays.map((stay) => ({ at: stay.changed_at, text: `${stay.overnight ? 'Menjadi menginap' : 'Tidak jadi menginap'}${by(stay)}` })),
  ].sort((a, b) => a.at - b.at) : []
  return <DetailDrawer open={guest !== null} onOpenChange={onClose} title={guest?.name} subtitle={guest ? GUEST_TYPES[guest.type] : undefined}
    actions={guest && inside && (onExit || setOvernight) && <>
      {onExit && <Button className="h-11" onClick={() => onExit(guest)}><LogOut />Catat keluar</Button>}
      {setOvernight && <Button className="h-11" variant="outline" disabled={busy} onClick={() => void toggle(guest)}>{guest.overnight ? 'Tidak jadi menginap' : 'Ubah jadi menginap'}</Button>}
    </>}>
    {guest && <div className="space-y-6">
      <DetailList>
        <DetailItem label="Masih di dalam">{inside ? `${guest.remaining} dari ${guest.people} orang` : 'Sudah keluar semua'}</DetailItem>
        <DetailItem label="Menginap">{guest.overnight ? 'Ya' : 'Tidak'}</DetailItem>
        {guest.note && <DetailItem label="Keperluan" wide>{guest.note}</DetailItem>}
      </DetailList>
      <PhotoStrip ids={guest.photos} label="Foto tamu" />
      <section className="space-y-2"><h3 className="text-sm font-semibold">Riwayat</h3>
        <ol className="space-y-2">{history.map((item, index) => <li key={index} className="flex gap-3 text-sm"><time className="w-28 shrink-0 text-muted-foreground tabular-nums">{when(item.at)}</time><span>{item.text}</span></li>)}</ol>
      </section>
    </div>}
  </DetailDrawer>
}

/** One line about a visit for lists. */
export const guestLine = (guest: Guest) => [guest.remaining > 0 ? `${guest.remaining} dari ${guest.people} orang di dalam` : 'sudah keluar', guest.overnight && 'menginap', `datang ${when(guest.arrived_at)}`].filter(Boolean).join(' · ')
