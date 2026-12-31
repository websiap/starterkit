/** @jsxImportSource react */
// Step 1: the bell patterns, as a few numbers from which the clock times follow.
import { useState } from 'react'
import { CalendarClock, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { NEW_BELL, clock, daysOf, planOf, planProblem, readClock, type Break, type Plan } from '../../bells'
import { LIMITS, type FullBell } from '../../contract'
import { byId, orderOf, periodsOf, weekOf } from '../../data'
import { DAY_NAMES } from '../../rules'
import { CARD, Field, SaveInput, SaveNumber, Title } from '../bits'
import { useSchool } from '../school'

export function Bells() {
  const { state, save } = useSchool()
  const add = () => save('saveBell', now => {
    let n = now.bells.length + 1
    while (now.bells.some(({ name }) => name.toLowerCase() === `pola ${n}`)) n++
    return { id: null, name: `Pola ${n}`, days: now.bells[0]?.days ?? daysOf(NEW_BELL) }
  }, 'Pola jam ditambahkan. Ubah nama dan jamnya di bawah.')
  return <>
    <Title text="Jam belajar" hint="Jam ke berapa mulai dan selesai dihitung sendiri. Buat pola lain bila ada tingkat yang jamnya berbeda.">
      <Button variant="outline" disabled={state.bells.length >= LIMITS.bells} onClick={() => void add()}><Plus />Pola jam lain</Button></Title>
    {state.bells.map(bell => <Pattern key={bell.id} bell={bell} />)}
  </>
}

function Pattern({ bell }: { bell: FullBell }) {
  const { state, save } = useSchool(), [perDay, setPerDay] = useState(false)
  const plan = planOf(bell.days), order = orderOf(state), used = state.classes.some(item => item.bell === bell.id)
  /** Works on the plan as it is when this change runs, so quick changes after each other all count. */
  const edit = (run: (plan: Plan) => void) => save('saveBell', now => {
    const { id, name, days } = byId(now.bells, bell.id)!, next = structuredClone(planOf(days))
    run(next)
    const problem = planProblem(next)
    if (problem) throw new Error(problem)
    return { id, name, days: daysOf(next) }
  })
  const start = async (text: string, set: (plan: Plan, minutes: number) => void) => {
    const minutes = readClock(text)
    if (minutes === null) toast.error('Tulis jam seperti 07.00.'); else await edit(next => set(next, minutes))
  }
  const own = (next: Plan, day: number) => (next.own[day] ??= structuredClone({ start: next.start, breaks: next.breaks }))
  return <section aria-label={`Pola jam ${bell.name}`} className={`${CARD} space-y-5 p-4`}>
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Nama pola" className="flex-1 basis-36">{id => <SaveInput id={id} maxLength={60} value={bell.name} onSave={name => save('saveBell', now => ({ id: bell.id, name, days: byId(now.bells, bell.id)!.days }))} />}</Field>
      <Field label="Jam masuk">{id => <SaveInput id={id} inputMode="numeric" className="w-24 tabular-nums" placeholder="07.00" value={clock(plan.start)} onSave={text => start(text, (next, minutes) => { next.start = minutes })} />}</Field>
      <Field label="Lama satu jam">{id => <span className="flex items-center gap-2 text-sm text-muted-foreground"><SaveNumber id={id} className="w-20 text-foreground" step={5} min={10} max={180} value={plan.minutes} onSave={minutes => edit(next => { next.minutes = minutes! })} />menit</span>}</Field>
      {state.bells.length > 1 && !used && <Button variant="ghost" size="icon" aria-label={`Hapus pola ${bell.name}`} onClick={() => void save('deleteBell', { id: bell.id }, 'Pola jam dihapus.')}><Trash2 /></Button>}
    </div>
    <div className="space-y-2"><p className="text-sm font-medium">Jumlah jam tiap hari <span className="font-normal text-muted-foreground">(0 berarti libur)</span></p>
      <div className="grid grid-cols-7 gap-1.5 sm:max-w-md">{order.map(day => <label key={day} className="space-y-1 text-center text-xs text-muted-foreground"><span>{day === 7 ? 'Ahd' : DAY_NAMES[day]!.slice(0, 3)}</span>
        <SaveNumber min={0} max={LIMITS.entries} aria-label={`Jumlah jam hari ${DAY_NAMES[day]}`} className="px-1 text-center text-foreground" value={plan.counts[day - 1]!} onSave={count => edit(next => { next.counts[day - 1] = count! })} /></label>)}</div></div>
    <div className="space-y-2"><p className="text-sm font-medium">Istirahat dan kegiatan</p>
      <Breaks list={plan.breaks} most={Math.max(...plan.counts)} edit={run => edit(next => run(next.breaks))} />
      <Button variant="ghost" size="sm" aria-expanded={perDay} onClick={() => setPerDay(!perDay)}><CalendarClock />{perDay ? 'Tutup aturan per hari' : 'Atur per hari'}</Button></div>
    {perDay && <ul className="divide-y rounded-lg border">{order.filter(day => plan.counts[day - 1]).map(day => {
      const shape = plan.own[day] ?? plan
      return <li key={day} className="space-y-2 p-3"><div className="flex flex-wrap items-center gap-2 text-sm"><span className="w-16 font-medium">{DAY_NAMES[day]}</span>
        <label className="flex items-center gap-1.5 text-muted-foreground">Masuk<SaveInput inputMode="numeric" className="h-8 w-20 text-foreground tabular-nums" aria-label={`Jam masuk hari ${DAY_NAMES[day]}`} value={clock(shape.start)} onSave={text => start(text, (next, minutes) => { own(next, day).start = minutes })} /></label>
        {plan.own[day] && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void edit(next => { delete next.own[day] })}>Samakan dengan hari lain</Button>}</div>
        <Breaks list={shape.breaks} most={plan.counts[day - 1]!} day={DAY_NAMES[day]} edit={run => edit(next => run(own(next, day).breaks))} /></li> })}</ul>}
    <Preview bell={bell} order={order} />
  </section>
}

function Breaks({ list, most, day, edit }: { list: Break[]; most: number; day?: string; edit: (run: (breaks: Break[]) => void) => Promise<unknown> }) {
  const of = day ? ` hari ${day}` : ''
  // A break after the last period would do nothing, so the page does not take one.
  const inside = list.map((item, i) => ({ item, i })).filter(({ item }) => item.after < most)
  const change = (i: number, part: Partial<Break>) => edit(breaks => { breaks[i] = { ...breaks[i]!, ...part }; breaks.sort((a, b) => a.after - b.after) })
  return <div className="space-y-2">{inside.map(({ item, i }) => <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
    <SaveInput className="h-8 w-32" maxLength={40} aria-label={`Nama istirahat ${i + 1}${of}`} value={item.label} onSave={label => change(i, { label: label.trim() || 'Istirahat' })} /><span>setelah jam ke</span>
    <SaveNumber className="h-8 w-16" min={1} max={most - 1} aria-label={`Istirahat ${i + 1}${of} setelah jam ke`} value={item.after} onSave={after => change(i, { after: after! })} /><span>selama</span>
    <SaveNumber className="h-8 w-18" min={5} max={240} step={5} aria-label={`Lama istirahat ${i + 1}${of}`} value={item.minutes} onSave={minutes => change(i, { minutes: minutes! })} /><span>menit</span>
    <Button variant="ghost" size="icon-sm" aria-label={`Hapus istirahat ${i + 1}${of}`} onClick={() => void edit(breaks => { breaks.splice(i, 1) })}><X /></Button></div>)}
    {most > 1 && <Button variant="outline" size="sm" onClick={() => void edit(breaks => { breaks.push({ after: Math.min(most - 1, (breaks.at(-1)?.after ?? 1) + 2), minutes: 15, label: 'Istirahat' }); breaks.sort((a, b) => a.after - b.after) })}><Plus />Istirahat{day && <span className="sr-only">{of}</span>}</Button>}</div>
}

/** The clock times, once for all days that have the same. */
function Preview({ bell, order }: { bell: FullBell; order: number[] }) {
  const groups = new Map<string, number[]>()
  for (const day of order) if (periodsOf(bell, day).length) { const key = JSON.stringify(bell.days[day]); groups.set(key, [...groups.get(key) ?? [], day]) }
  if (!groups.size) return <p className="border-t pt-4 text-sm text-muted-foreground">Semua hari libur. Isi jumlah jam di atas.</p>
  return <div className="space-y-3 border-t pt-4"><p className="text-sm font-semibold">{weekOf(bell)} jam seminggu.</p>{[...groups.values()].map(days => {
    const list = bell.days[days[0]!]!
    let n = 0
    return <div key={days[0]} className="space-y-1.5"><p className="text-xs text-muted-foreground"><b className="text-foreground">{days.map(day => DAY_NAMES[day]).join(', ')}</b> · selesai pukul {clock(list.at(-1)!.end)}</p>
      <div className="flex flex-wrap gap-1 text-xs tabular-nums">{list.map(entry => entry.kind === 'lesson' ? <span key={entry.start} className="rounded border bg-background px-1.5 py-1"><b>{++n}</b> {clock(entry.start)}</span>
        : <span key={entry.start} className="rounded bg-muted px-1.5 py-1 text-muted-foreground">{entry.label} {entry.end - entry.start} menit</span>)}</div></div>
  })}</div>
}
