/** @jsxImportSource react */
import { useState } from 'react'
import { CalendarDays, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { REPEAT_LABEL, dayDate, longDate, nextDates, type EventInput, type EventRow, type Repeat } from '../contract'
import { ErrorBox, Field, Line, Lines, Load, Section } from './bits'
import { useMe } from './me'

const URL_EVENTS = '/api/bukuwarga/events'
/** `Minggu, 27 Desember 2026, 07.00 · Balai warga`. */
export const eventNote = (row: Pick<EventRow, 'time' | 'place' | 'repeat'> & { person?: string }, date: string) =>
  [`${dayDate(date)}${row.time ? `, ${row.time.replace(':', '.')}` : ''}`, row.place, row.person, row.repeat !== 'none' && REPEAT_LABEL[row.repeat]].filter(Boolean).join(' · ')

export default function Events() {
  const { can, today } = useMe()
  const [editing, setEditing] = useState<EventRow | 'new' | null>(null)
  const [deleting, setDeleting] = useState<EventRow | null>(null)
  const edit = can('news'), add = edit && <Button onClick={() => setEditing('new')}><Plus />Tambah kegiatan</Button>
  const line = (row: EventRow) => <Line key={row.id} title={row.title} note={eventNote(row, row.next ?? row.date)}>
    {edit && <RowActions label={`Aksi untuk ${row.title}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(row) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(row) }]} />}</Line>
  return <div className="space-y-6">
    <PageHeader title="Kegiatan" description="Lima kegiatan terdekat tampil di link warga, tanpa nama penanggung jawab." actions={add} />
    <Load<{ items: EventRow[] }> url={URL_EVENTS}>{({ items }) => {
      const coming = items.filter(row => row.next), over = items.filter(row => !row.next)
      return items.length === 0 ? <EmptyState icon={CalendarDays} title="Belum ada kegiatan." description="Catat rapat, kerja bakti, posyandu, atau pengajian. Bisa berulang setiap minggu atau bulan." action={add} />
        : <><Section title="Akan datang"><Lines count={coming.length} empty="Tidak ada kegiatan yang akan datang.">{coming.map(line)}</Lines></Section>
          {over.length > 0 && <Section title="Sudah lewat"><Lines count={over.length} empty="">{over.map(line)}</Lines></Section>}</>
    }}</Load>
    {editing && <Editor row={editing === 'new' ? null : editing} today={today} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={deleting !== null} onOpenChange={open => { if (!open) setDeleting(null) }} destructive title={`Hapus ${deleting?.title}?`} description={deleting?.repeat === 'none' ? 'Kegiatan ini hilang dari daftar dan link warga.' : 'Semua pengulangannya ikut terhapus. Untuk menghentikan mulai tanggal tertentu, isi tanggal berakhir.'} confirmLabel="Hapus" onConfirm={() => request(`${URL_EVENTS}/${deleting!.id}`, 'DELETE')} />
  </div>
}

function Editor({ row, today, onClose }: { row: EventRow | null; today: string; onClose: () => void }) {
  const [start] = useState<EventInput>(() => row ? { title: row.title, date: row.date, time: row.time, place: row.place, person: row.person, repeat: row.repeat, until: row.until } : { title: '', date: today, time: '', place: '', person: '', repeat: 'none', until: null })
  const [form, setForm] = useState(start)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<EventInput>) => setForm({ ...form, ...patch })
  const dates = form.repeat !== 'none' && form.date ? nextDates(form, today > form.date ? today : form.date, 3) : []
  async function save() {
    setBusy(true); setError('')
    try { await request(row ? `${URL_EVENTS}/${row.id}` : URL_EVENTS, row ? 'PUT' : 'POST', form); toast.success('Kegiatan disimpan.'); onClose() }
    catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={row ? 'Ubah kegiatan' : 'Tambah kegiatan'} dirty={JSON.stringify(form) !== JSON.stringify(start)} busy={busy} onSubmit={() => void save()}>
    <ErrorBox message={error} />
    <Field label="Nama kegiatan" htmlFor="title"><Input id="title" required maxLength={100} value={form.title} onChange={e => set({ title: e.target.value })} placeholder="Misalnya: Posyandu balita" /></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label={form.repeat === 'none' ? 'Tanggal' : 'Tanggal pertama'} htmlFor="date"><Input id="date" type="date" required value={form.date} onChange={e => set({ date: e.target.value })} /></Field>
      <Field label="Jam" htmlFor="time"><Input id="time" type="time" value={form.time} onChange={e => set({ time: e.target.value })} /></Field>
    </div>
    <div className="grid grid-cols-2 items-start gap-4">
      <Field label="Berulang" htmlFor="repeat"><NativeSelect id="repeat" value={form.repeat} onChange={e => set({ repeat: e.target.value as Repeat })}>{Object.entries(REPEAT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></Field>
      {form.repeat !== 'none' && <Field label="Berakhir" htmlFor="until" hint="Kosongkan bila seterusnya."><Input id="until" type="date" min={form.date} value={form.until ?? ''} onChange={e => set({ until: e.target.value || null })} /></Field>}
    </div>
    {dates.length > 0 && <p className="text-sm text-muted-foreground">Berikutnya: {dates.map(longDate).join(', ')}.</p>}
    <Field label="Tempat" htmlFor="place"><Input id="place" maxLength={100} value={form.place} onChange={e => set({ place: e.target.value })} /></Field>
    <Field label="Penanggung jawab" htmlFor="person" hint="Hanya dilihat pengurus."><Input id="person" maxLength={100} value={form.person} onChange={e => set({ person: e.target.value })} /></Field>
  </FormSheet>
}
