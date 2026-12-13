/** @jsxImportSource react */
// Section A (the condition of the post) and section B (activities).
import { useState } from 'react'
import { toast } from './toast'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { ACTIVITIES, CONDITIONS, checkActivity, type Activity, type ActivityKey, type Conditions } from '../contract'
import { clock, localDate } from './format'
import { newOp, write } from './live'
import { Choice, FormError, SpeechField, message } from './parts'

const GOOD = Object.fromEntries(CONDITIONS.map(({ key }) => [key, 0])) as Conditions
export const saveConditions = (shiftId: string, value: Conditions = GOOD) => write(newOp('section.save', { shift_id: shiftId, section: 'a', value }))

export function ConditionForm({ shiftId, value, onClose }: { shiftId: string; value: Conditions | null | undefined; onClose: () => void }) {
  const [conditions, setConditions] = useState<Conditions>(value ?? GOOD)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const problems = Object.values(conditions).filter((choice) => choice === 1).length
  async function save() {
    setBusy(true)
    try { await saveConditions(shiftId, conditions); toast.success('Kondisi pos tersimpan'); onClose() } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title="Kondisi pos" description="Pilih keadaan setiap bagian." dirty={JSON.stringify(conditions) !== JSON.stringify(value ?? GOOD)} busy={busy} onSubmit={() => void save()}
    submitLabel={busy ? 'Menyimpan…' : problems ? `Simpan, ${problems} bermasalah` : 'Simpan, semua baik'}>
    <FormError>{error}</FormError>
    {CONDITIONS.map(({ key, label, choices }) => <Choice key={key} label={label} value={String(conditions[key])} disabled={busy} onChange={(choice) => setConditions({ ...conditions, [key]: Number(choice) as 0 | 1 })} options={choices.map((text, index) => ({ value: String(index), label: text }))} />)}
  </FormSheet>
}

/** The date of a time the officer picks: one later than now was yesterday (a shift over midnight). */
function dateFor(time: string): string {
  const date = new Date()
  if (time > clock(date)) date.setDate(date.getDate() - 1)
  return localDate(date)
}

/** Adds an activity, or changes or removes `entry`. Section B is saved as a whole. */
export function ActivityForm({ shiftId, activities, entry, onClose }: { shiftId: string; activities: Activity[]; entry?: Activity; onClose: () => void }) {
  const [key, setKey] = useState<ActivityKey>(entry?.key ?? 'patrol')
  const [time, setTime] = useState(entry?.time ?? clock(new Date()))
  const [result, setResult] = useState<Activity['result']>(entry?.result ?? 'safe')
  const [note, setNote] = useState(entry?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const store = (value: Activity[]) => write(newOp('section.save', { shift_id: shiftId, section: 'b', value }))
  async function save() {
    const activity = checkActivity({ id: entry?.id ?? crypto.randomUUID(), key, time, date: entry && entry.time === time ? entry.date : dateFor(time), result, note })
    if (typeof activity === 'string') return setError(activity)
    setBusy(true)
    try {
      await store(entry ? activities.map((other) => (other.id === entry.id ? activity : other)) : [...activities, activity])
      toast.success(result === 'safe' ? 'Tercatat: aman' : 'Temuan tercatat')
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title={entry ? 'Ubah patroli' : 'Catat patroli'} dirty={entry ? note !== entry.note || key !== entry.key || time !== entry.time || result !== entry.result : note !== ''} busy={busy} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}
    footer={entry && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setRemoving(true)}>Hapus</Button>}>
    <FormError>{error}</FormError>
    <div className="space-y-2"><p className="text-sm font-medium">Kegiatan</p><div role="radiogroup" aria-label="Kegiatan" className="flex flex-wrap gap-2">
      {ACTIVITIES.map((item) => <button key={item.key} type="button" role="radio" aria-checked={key === item.key} disabled={busy} onClick={() => setKey(item.key)} className="min-h-11 rounded-lg border px-4 text-sm font-medium aria-checked:border-primary aria-checked:bg-accent aria-checked:text-accent-foreground">{item.short}</button>)}
    </div></div>
    <div className="space-y-2"><Label htmlFor="activity-time">Jam</Label><Input id="activity-time" type="time" required className="h-11 w-36 text-base" disabled={busy} value={time} onChange={(event) => setTime(event.target.value)} /></div>
    <Choice label="Hasilnya" value={result} onChange={setResult} disabled={busy} options={[{ value: 'safe', label: 'Aman' }, { value: 'finding', label: 'Ada temuan' }]} />
    <SpeechField id="activity-note" label={result === 'finding' ? 'Apa yang ditemukan?' : 'Keterangan'} hint={result === 'finding' ? undefined : '(opsional)'} value={note} onChange={setNote} maxLength={1000} rows={3} placeholder="Contoh: Pintu gudang belakang tidak terkunci" disabled={busy} />
    <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Hapus catatan ini?" description="Catatan hilang dari laporan shift ini." confirmLabel="Hapus" destructive
      onConfirm={async () => { await store(activities.filter((other) => other.id !== entry?.id)); onClose() }} />
  </FormSheet>
}
