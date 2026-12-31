/** @jsxImportSource react */
// The sample schools to choose from (SPEC 4): in the first run, and later instead of the one that is loaded.
import { useState } from 'react'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { cn } from '@/ui/utils'
import { SAMPLES, type SampleId } from '../contract'
import { useRun } from './generate/run'
import { useSchool } from './school'

export function SampleList({ chosen, disabled, onPick, className }: { chosen?: SampleId; disabled?: boolean; onPick: (id: SampleId) => void; className?: string }) {
  return <ul className={cn('grid gap-2 sm:grid-cols-2', className)}>{SAMPLES.map(({ id, name, size, text }) => <li key={id}><button type="button" disabled={disabled} aria-pressed={chosen === undefined ? undefined : id === chosen} onClick={() => onPick(id)}
    className="flex h-full w-full flex-col justify-start rounded-lg border bg-background p-3 text-left text-sm outline-none hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-accent">
    <span className="block font-medium">{name}</span><span className="block text-xs text-muted-foreground">{size}</span><span className="mt-1 block text-xs text-muted-foreground">{text}</span></button></li>)}</ul>
}

/** Asks which sample to load. In a school with a sample it says what is replaced. */
export function SampleDialog({ onClose }: { onClose: () => void }) {
  const { state, change } = useSchool(), { clear } = useRun(), [chosen, setChosen] = useState<SampleId>(SAMPLES[0].id), published = state.drafts.some(({ status }) => status === 'published')
  return <ConfirmDialog open onOpenChange={open => { if (!open) onClose() }} title={state.about.sample ? 'Ganti sekolah contoh' : 'Pilih sekolah contoh'} confirmLabel="Muat contoh" destructive={state.about.sample}
    description={state.about.sample ? `Data yang sekarang diganti semuanya, juga yang kamu tambahkan sendiri dan semua draf.${published ? ' Jadwal yang terbit ikut dihapus, jadi tautannya kosong sampai kamu menerbitkan lagi.' : ''}` : 'Semua nama di dalamnya karangan. Datanya bisa dihapus sekaligus.'}
    onConfirm={async () => { await change('loadSample', { sample: chosen }); clear() }}><SampleList chosen={chosen} onPick={setChosen} className="-mx-1 max-h-[45dvh] overflow-y-auto p-1" /></ConfirmDialog>
}
