/** @jsxImportSource react */
// How many teachers a school needs. It starts from the data; a number typed here only answers "what if". The load of a
// teacher is the exception: that is a setting of the school.
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'
import { classHours, taught, teachersNeeded, weekOf } from '../../data'
import { CARD, SaveNumber } from '../bits'
import { useSchool } from '../school'

const round = (n: number) => Math.round(n * 10) / 10

export function Calculator({ className }: { className?: string }) {
  const { state, save } = useSchool(), { classes, teachers, about } = state, [guess, setGuess] = useState<{ classes?: string; hours?: string }>({})
  const average = classes.length ? round(classes.reduce((sum, { id }) => sum + classHours(state, id), 0) / classes.length) : 0
  const shown = { classes: guess.classes ?? String(classes.length || 6), hours: guess.hours ?? String(average || 40) }, guessing = guess.classes !== undefined || guess.hours !== undefined
  const total = !guessing && average ? taught(state) : Math.round(Math.max(0, Number(shown.classes) || 0) * Math.max(0, Number(shown.hours) || 0))
  const week = Math.max(1, ...state.bells.map(weekOf)), { need, atOnce, limited } = teachersNeeded(total, about.load, week), have = teachers.length
  const raised = have ? Math.ceil(total / have) : 0
  const line = 'flex items-center justify-between gap-2 text-sm', unit = 'w-8 text-xs text-muted-foreground'
  return <aside className={cn(CARD, 'space-y-4 p-4', className)} aria-label="Hitung kebutuhan guru"><h2 className="font-semibold">Hitung kebutuhan guru</h2>
    <div className="space-y-2">{([['classes', 'Jumlah kelas', 'kelas'], ['hours', 'Jam per kelas', 'jam']] as const).map(([key, label, of]) => <label key={key} className={line}>{label}<span className="flex items-center gap-1.5"><Input type="number" min={0} step="any" className="h-8 w-20 px-2 text-right tabular-nums" value={shown[key]} onChange={event => setGuess({ ...guess, [key]: event.target.value })} /><span className={unit}>{of}</span></span></label>)}
      <label className={line}>Beban satu guru<span className="flex items-center gap-1.5"><SaveNumber min={1} max={60} className="h-8 w-20 px-2 text-right" value={about.load} onSave={load => save('setLoad', { load: load! })} /><span className={unit}>jam</span></span></label></div>
    <div className="border-t pt-3"><p className="text-sm text-muted-foreground">Idealnya butuh</p><p className="text-3xl font-semibold tabular-nums">{need} guru</p><p className="mt-1 text-sm text-muted-foreground">{total} jam mengajar seminggu dibagi {about.load} jam per guru.{limited && ` Setiap jam ada sekitar ${atOnce} kelas yang belajar bersamaan, jadi tidak bisa kurang dari itu.`}</p></div>
    {have > 0 && <div className="border-t pt-3 text-sm"><p><b>{have} guru</b> sudah terdaftar, rata-rata {round(total / have).toLocaleString('id-ID')} jam per guru.</p>
      <p className={cn('mt-1', have < need ? 'text-destructive' : 'text-success')}>{have < need ? `Kurang ${need - have} guru${raised <= Math.min(40, week) ? `, atau naikkan beban per guru jadi ${raised} jam` : ''}.` : have === need ? 'Jumlahnya pas.' : `Cukup, lebih ${have - need} guru.`}</p></div>}
    {guessing && <><p className="text-xs text-muted-foreground">Ini hanya perkiraan. Data sekolah tidak berubah.</p><Button variant="outline" size="sm" className="w-full" onClick={() => setGuess({})}>{average ? 'Pakai angka dari data' : 'Kembali ke awal'}</Button></>}
  </aside>
}
