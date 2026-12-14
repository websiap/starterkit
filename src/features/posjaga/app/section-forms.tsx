/** @jsxImportSource react */
// Section A (the condition of the post) and section B (activities).
import { useState } from 'react'
import { toast } from './toast'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { ACTIVITIES, CONDITIONS, checkActivities, type Activity, type ActivityDraft, type ActivityKey, type Conditions } from '../contract'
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

type Draft = ActivityDraft & { noted?: boolean }
const CHIP = 'min-h-11 rounded-lg border px-4 text-sm font-medium aria-checked:border-primary aria-checked:bg-accent aria-checked:text-accent-foreground disabled:opacity-60'

/** Adds the activities of one round, or changes or removes `entry`. Section B is saved as a whole. */
export function ActivityForm({ shiftId, activities, entry, onClose }: { shiftId: string; activities: Activity[]; entry?: Activity; onClose: () => void }) {
  // Nothing is chosen at first: a choice made for the officer would stay in the report next to the ones they tap.
  const [drafts, setDrafts] = useState<Draft[]>(entry ? [{ key: entry.key, result: entry.result, note: entry.note }] : [])
  const [time, setTime] = useState(entry?.time ?? clock(new Date()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const several = drafts.length > 1
  const single = several ? undefined : drafts[0]
  const store = (value: Activity[]) => write(newOp('section.save', { shift_id: shiftId, section: 'b', value }))
  const change = (key: ActivityKey, patch: Partial<Draft>) => setDrafts(drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  function pick(key: ActivityKey) {
    setError('')
    if (entry) return setDrafts(drafts.map((draft) => ({ ...draft, key })))
    setDrafts(ACTIVITIES.flatMap((item): Draft[] => {
      const draft = drafts.find((other) => other.key === item.key)
      if (item.key !== key) return draft ? [draft] : []
      return draft ? [] : [{ key, result: 'safe', note: '' }]
    }))
  }
  async function save() {
    const list = checkActivities(drafts.map(({ key, result, note }) => ({ key, result, note })), { time, date: entry && entry.time === time ? entry.date : dateFor(time) })
    if (typeof list === 'string') return setError(list)
    setBusy(true)
    try {
      await store(entry ? activities.map((other) => (other.id === entry.id ? { ...list[0]!, id: entry.id } : other)) : [...activities, ...list])
      const findings = list.filter((item) => item.result === 'finding').length
      toast.success(several ? `${list.length} kegiatan tercatat: ${findings ? `${findings} temuan` : 'semua aman'}` : findings ? 'Temuan tercatat' : 'Tercatat: aman')
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  const noteField = ({ key, result, note }: Draft) => <SpeechField id={`activity-note-${key}`} label={result === 'finding' ? 'Apa yang ditemukan?' : 'Keterangan'} hint={result === 'finding' ? undefined : '(opsional)'} value={note}
    onChange={(value) => change(key, { note: value, noted: true })} maxLength={1000} rows={several ? 2 : 3} placeholder="Contoh: Pintu gudang belakang tidak terkunci" disabled={busy} />
  const dirty = entry ? single?.note !== entry.note || single.key !== entry.key || time !== entry.time || single.result !== entry.result : drafts.length > 0
  return <FormSheet open onOpenChange={onClose} title={entry ? 'Ubah patroli' : 'Catat patroli'} dirty={dirty} busy={busy} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : several ? `Simpan ${drafts.length} kegiatan` : 'Simpan'}
    footer={entry && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setRemoving(true)}>Hapus</Button>}>
    <FormError>{error}</FormError>
    <div className="space-y-2"><p className="text-sm font-medium">Kegiatan {!entry && <span className="ml-1 font-normal text-muted-foreground">(bisa pilih beberapa)</span>}</p><div role={entry ? 'radiogroup' : 'group'} aria-label="Kegiatan" className="flex flex-wrap gap-2">
      {ACTIVITIES.map((item) => <button key={item.key} type="button" role={entry ? 'radio' : 'checkbox'} aria-checked={drafts.some((draft) => draft.key === item.key)} disabled={busy} onClick={() => pick(item.key)} className={CHIP}>{item.short}</button>)}
    </div></div>
    <div className="space-y-2"><Label htmlFor="activity-time">Jam</Label><Input id="activity-time" type="time" required className="h-11 w-36 text-base" disabled={busy} value={time} onChange={(event) => setTime(event.target.value)} /></div>
    {single && <>
      <Choice label="Hasilnya" value={single.result} onChange={(result) => change(single.key, { result })} disabled={busy} options={[{ value: 'safe', label: 'Aman' }, { value: 'finding', label: 'Ada temuan' }]} />
      {noteField(single)}
    </>}
    {several && <div className="space-y-2">
      <div><p className="text-sm font-medium">Hasilnya</p><p className="text-sm text-muted-foreground">Tercatat aman, kecuali yang Anda tandai.</p></div>
      <ul className="divide-y rounded-lg border">{drafts.map((draft) => {
        const { short } = ACTIVITIES.find((item) => item.key === draft.key)!
        const finding = draft.result === 'finding'
        return <li key={draft.key} className="space-y-3 p-3">
          <div className="flex items-center justify-between gap-3"><span className="text-sm">{short}</span>
            <button type="button" role="checkbox" aria-checked={finding} aria-label={`Ada temuan: ${short}`} disabled={busy} onClick={() => change(draft.key, { result: finding ? 'safe' : 'finding' })} className={CHIP}>Ada temuan</button></div>
          {/* A note already typed stays in sight, also when the activity is marked safe again: it will be saved. */}
          {(finding || draft.note || draft.noted) && noteField(draft)}
        </li>
      })}</ul>
    </div>}
    <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Hapus catatan ini?" description="Catatan hilang dari laporan shift ini." confirmLabel="Hapus" destructive
      onConfirm={async () => { await store(activities.filter((other) => other.id !== entry?.id)); onClose() }} />
  </FormSheet>
}
