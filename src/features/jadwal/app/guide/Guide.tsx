/** @jsxImportSource react */
// "Susun jadwal" (SPEC 5): everything a timetable needs on one page, in steps that can be opened in any order.
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { stepsOf, type StepId } from '../../data'
import { CARD } from '../bits'
import { useRun } from '../generate/run'
import { SampleDialog } from '../Samples'
import { useSchool } from '../school'
import { Bells } from './Bells'
import { Calculator } from './Calculator'
import { Classes } from './Classes'
import { Duties } from './Duties'
import { Make } from './Make'
import { Subjects } from './Subjects'
import { Teachers } from './Teachers'
import { Terms } from './Terms'
import { useStep } from './steps'

const VIEWS: Record<StepId, () => React.ReactNode> = { jam: Bells, kelas: Classes, mapel: Subjects, guru: Teachers, tugas: Duties, buat: Make }
const PREPARE = [['Jam belajar', 'Jam masuk, lama satu jam pelajaran, dan waktu istirahat.'], ['Daftar kelas', 'Tingkat dan jumlah kelas di tiap tingkat.'], ['Mapel dan jamnya', 'Berapa jam seminggu untuk tiap tingkat.'], ['Daftar guru', 'Nama, mapel yang diajar, dan hari yang tidak bisa.']]

export function Guide() {
  const { state, saving } = useSchool(), [step, go] = useStep(), [params, setParams] = useSearchParams(), steps = stepsOf(state), at = steps.findIndex(({ id }) => id === step)
  const View = VIEWS[step], before = steps[at - 1], next = steps[at + 1], wide = step === 'tugas'
  const [picking, setPicking] = useState(false), hasData = [state.classes, state.teachers, state.subjects, state.rooms, state.lessons, state.drafts].some(list => list.length)
  // The address keeps the open step, so finishing it does not move the page to the next one.
  const pinned = params.get('langkah') === step
  useEffect(() => { if (!pinned) setParams(now => { now.set('langkah', step); return now }, { replace: true }) }, [pinned, step, setParams])
  return <div className="space-y-5">
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2"><h1 className="text-2xl font-semibold tracking-tight">Susun jadwal</h1>
      <span role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">{saving ? <><Loader2 className="size-3.5 animate-spin" />Menyimpan…</> : <><Check className="size-3.5" />Tersimpan</>}</span><div className="ml-auto min-w-0"><Terms /></div></header>
    {state.about.sample && <Sample onChange={() => setPicking(true)} />}
    <nav aria-label="Langkah" className={`${CARD} grid grid-cols-6 overflow-hidden`}>{steps.map(({ id, label, note, state }, i) => <button key={id} type="button" aria-current={id === step ? 'step' : undefined} aria-label={`Langkah ${i + 1}: ${label}, ${note}`} onClick={() => go(id)}
      className={cn('flex min-w-0 flex-col items-center gap-1.5 border-b-2 border-b-transparent p-2 text-center hover:bg-accent/60 aria-[current=step]:border-b-primary aria-[current=step]:bg-accent sm:p-3 lg:flex-row lg:gap-3 lg:text-left', i > 0 && 'border-l border-l-border')}>
      <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold', state === 'done' ? 'bg-primary text-primary-foreground' : state === 'bad' ? 'bg-destructive text-white' : 'border-2 border-input text-muted-foreground')}>{state === 'done' ? <Check className="size-3.5" /> : state === 'bad' ? '!' : i + 1}</span>
      <span className="hidden min-w-0 sm:block"><span className="block text-xs font-medium lg:text-sm">{label}</span><span className={cn('hidden truncate text-xs lg:block', state === 'bad' ? 'text-destructive' : 'text-muted-foreground')}>{note}</span></span></button>)}</nav>
    <p className="text-sm text-muted-foreground lg:hidden">Langkah {at + 1} dari {steps.length}: <b className="text-foreground">{steps[at]!.label}</b>, {steps[at]!.note}</p>
    {step === 'jam' && !state.classes.length && <section className={`${CARD} p-5`}><h2 className="font-semibold">Siapkan dulu empat hal ini</h2><ul className="mt-3 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">{PREPARE.map(([what, how]) => <li key={what}><span className="block font-medium">{what}</span><span className="text-muted-foreground">{how}</span></li>)}</ul><p className="mt-4 text-sm text-muted-foreground">Belum lengkap juga tidak apa-apa. Semua tersimpan sendiri dan bisa dilanjutkan kapan saja.</p>{!hasData && <Button variant="outline" size="sm" className="mt-4" onClick={() => setPicking(true)}>Lihat sekolah contoh dulu</Button>}</section>}
    {picking && <SampleDialog onClose={() => setPicking(false)} />}
    <div className={cn('grid items-start gap-6', !wide && 'xl:grid-cols-[minmax(0,1fr)_17rem]')}>
      <section className="min-w-0 space-y-6" aria-label={steps[at]!.label}><View />
        <div className="flex items-center justify-between gap-2 border-t pt-4">{before ? <Button variant="ghost" onClick={() => go(before.id)}><ArrowLeft />{before.label}</Button> : <span />}{next && <Button onClick={() => go(next.id)}>Lanjut: {next.label}<ArrowRight /></Button>}</div></section>
      <Calculator className={wide ? 'max-w-xl' : 'xl:sticky xl:top-20'} />
    </div>
  </div>
}

function Sample({ onChange }: { onChange: () => void }) {
  const { change } = useSchool(), { clear, running } = useRun(), [asking, setAsking] = useState(false)
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3 text-sm"><p className="flex-1 basis-60 text-muted-foreground">Ini sekolah contoh. Coba ubah apa saja, lalu kosongkan bila siap mengisi data sekolah sendiri.</p><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={running !== null} onClick={onChange}>Ganti contoh</Button><Button variant="outline" size="sm" disabled={running !== null} onClick={() => setAsking(true)}>Hapus data contoh</Button></div>
    <ConfirmDialog open={asking} onOpenChange={setAsking} destructive title="Hapus data contoh?" description="Semua guru, kelas, mapel, ruang, pola jam, dan pelajaran dihapus, juga yang kamu tambahkan sendiri. Nama sekolah dan semester tetap ada." confirmLabel="Hapus semuanya" onConfirm={async () => { await change('emptySchool', {}); clear() }} /></div>
}
