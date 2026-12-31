/** @jsxImportSource react */
// The school's own rules (SPEC 13), below the priorities of step 6: what the solver must or should keep.
import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { FormSheet } from '@/ui/FormSheet'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { LIMITS } from '../../contract'
import { byId, periodsOf, ruleText } from '../../data'
import type { SchoolRule } from '../../rules'
import { CARD, Chip, Chips, Field, SELECT } from '../bits'
import { useSchool } from '../school'

type Kind = SchoolRule['kind']
const KINDS: Record<Kind, { label: string; hint: string }> = {
  apart: { label: 'Tidak di hari yang sama', hint: 'Misalnya Matematika dan Fisika tidak bertemu di satu hari dalam satu kelas.' },
  next: { label: 'Tidak berurutan', hint: 'Misalnya PJOK tidak tepat sebelum atau sesudah Matematika. Kalau ada istirahat di antaranya, itu boleh.' },
  only: { label: 'Hanya di jam pertama atau terakhir', hint: 'Misalnya PJOK hanya di 4 jam pertama.' },
  together: { label: 'Serentak di beberapa kelas', hint: 'Misalnya B. Inggris VII-A dan VII-B di jam yang sama. Gurunya harus berbeda, dan pembagian jamnya sama.' },
  patterns: { label: 'Guru di dua pola jam', hint: 'Misalnya guru yang mengajar pagi dan sore di hari yang sama, paling banyak 2 hari seminggu.' },
}
const NEW: SchoolRule = { id: 0, kind: 'apart', strict: true, subjects: [], classes: [], teachers: [], edge: 'first', n: 4 }

export function Rules() {
  const { state, save } = useSchool(), [open, setOpen] = useState<SchoolRule | null>(null), full = state.rules.length >= LIMITS.rules
  return <section id="aturan" className="scroll-mt-20 space-y-2" aria-label="Aturan sekolah">
    <div className="flex flex-wrap items-end justify-between gap-2"><div className="min-w-0 flex-1 basis-64"><h3 className="text-sm font-medium">Aturan sekolah</h3><p className="text-xs text-muted-foreground">Boleh kosong. Bentrok guru, kelas, dan ruang selalu dihindari tanpa aturan ini.</p></div>
      <Button variant="outline" size="sm" disabled={full || !state.subjects.length} title={full ? `Paling banyak ${LIMITS.rules} aturan.` : undefined} onClick={() => setOpen(NEW)}><Plus />Tambah aturan</Button></div>
    {state.rules.length > 0 && <ul className={`${CARD} divide-y px-4`}>{state.rules.map(rule => { const { text, scope } = ruleText(state, rule); return <li key={rule.id} className="flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1"><p className="text-sm">{text}</p><p className="text-xs text-muted-foreground">{scope} · {rule.strict ? 'Harus' : 'Sebisanya'}</p></div>
      <Button variant="ghost" size="icon-sm" aria-label={`Ubah aturan: ${text}`} onClick={() => setOpen(rule)}><Pencil /></Button><Button variant="ghost" size="icon-sm" aria-label={`Hapus aturan: ${text}`} onClick={() => void save('deleteRule', { id: rule.id }, 'Aturan dihapus.')}><Trash2 /></Button></li> })}</ul>}
    {open && <RuleSheet key={open.id} rule={open} onClose={() => setOpen(null)} />}
  </section>
}

function RuleSheet({ rule, onClose }: { rule: SchoolRule; onClose: () => void }) {
  const { state, save, saving } = useSchool(), [form, setForm] = useState(rule), set = (more: Partial<SchoolRule>) => setForm(now => ({ ...now, ...more }))
  const { kind, strict, subjects, classes, teachers, edge, n } = form, two = kind === 'apart' || kind === 'next'
  const most = Math.max(1, ...state.bells.flatMap(bell => [1, 2, 3, 4, 5, 6, 7].map(day => periodsOf(bell, day).length)))
  // A kind that cannot matter in this school is not offered.
  const kinds = (Object.keys(KINDS) as Kind[]).filter(item => item === rule.kind || (item === 'patterns' ? state.bells.length > 1 : item !== 'together' || state.classes.length > 1))
  const ready = kind === 'patterns' || (subjects.length >= (two ? 2 : 1) && (kind !== 'together' || classes.length !== 1))
  async function submit() { if (await save('saveRule', { ...form, id: rule.id || null }, 'Aturan disimpan.')) onClose() }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={rule.id ? 'Ubah aturan' : 'Tambah aturan'} dirty={JSON.stringify(form) !== JSON.stringify(rule)} busy={saving} onSubmit={() => void submit()}>
    <Field label="Jenis aturan" hint={KINDS[kind].hint}>{id => <select id={id} className={`${SELECT} w-full`} value={kind} onChange={event => { const next = event.target.value as Kind; set({ kind: next, n: next === 'patterns' ? 2 : next === 'only' ? Math.min(4, most) : n }) }}>{kinds.map(item => <option key={item} value={item}>{KINDS[item].label}</option>)}</select>}</Field>
    {kind !== 'patterns' && <Field group label="Mapel" hint={two ? 'Pilih dua atau lebih.' : undefined}>{() => <Chips items={state.subjects} value={subjects} onChange={value => { if (value.length <= 20) set({ subjects: value }) }} />}</Field>}
    {kind === 'only' && <div className="flex flex-wrap items-start gap-3"><Field label="Berapa jam">{id => <select id={id} className={SELECT} value={n} onChange={event => set({ n: Number(event.target.value) })}>{Array.from({ length: Math.max(most, n) }, (_, i) => <option key={i} value={i + 1}>{i + 1} jam</option>)}</select>}</Field>
      <Field group label="Di mana">{() => <div className="flex gap-1.5"><Chip on={edge === 'first'} onClick={() => set({ edge: 'first' })}>Jam pertama</Chip><Chip on={edge === 'last'} onClick={() => set({ edge: 'last' })}>Jam terakhir</Chip></div>}</Field></div>}
    {kind === 'patterns' ? <><Field label="Paling banyak">{id => <select id={id} className={SELECT} value={n} onChange={event => set({ n: Number(event.target.value) })}>{[0, 1, 2, 3, 4, 5, 6].map(days => <option key={days} value={days}>{days ? `${days} hari seminggu` : 'Tidak pernah'}</option>)}</select>}</Field>
      <Who all="Semua guru" items={state.teachers} value={teachers} onChange={value => set({ teachers: value })} label="Untuk guru" /></>
      : <Who all="Semua kelas" items={state.classes} value={classes} onChange={value => set({ classes: value })} label="Untuk kelas" hint={kind === 'together' && classes.length === 1 ? 'Pilih paling sedikit dua kelas.' : undefined} />}
    <Field group label="Seberapa penting" hint={strict ? 'Tidak pernah dilanggar. Pelajaran yang tidak bisa menurutinya tidak mendapat tempat.' : 'Diusahakan, tetapi boleh dilanggar supaya semua pelajaran mendapat tempat.'}>{() => <div className="flex gap-1.5"><Chip on={strict} onClick={() => set({ strict: true })}>Harus</Chip><Chip on={!strict} onClick={() => set({ strict: false })}>Sebisanya</Chip></div>}</Field>
    {ready && <p className="rounded-lg bg-muted px-3 py-2 text-sm" role="status">{ruleText(state, form).text}.</p>}
  </FormSheet>
}

/** All of them, or some: none chosen means all. */
function Who({ all, items, value, onChange, label, hint }: { all: string; items: { id: number; name: string }[]; value: number[]; onChange: (value: number[]) => void; label: string; hint?: string }) {
  return <Field group label={label} hint={hint}>{() => <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto"><Chip on={!value.length} onClick={() => onChange([])}>{all}</Chip><Chips items={items} value={value.filter(id => byId(items, id))} onChange={onChange} /></div>}</Field>
}
