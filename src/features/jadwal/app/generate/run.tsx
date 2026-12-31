/** @jsxImportSource react */
// One run of the solver. It lives above the steps, so the other steps can be opened while it works.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { queryClient } from '@/ui/shared'
import { byId, weightsOf } from '../../data'
import type { Placement } from '../../rules'
import type { Progress } from '../../solver'
import { useStep } from '../guide/steps'
import { draftKey, useSchool } from '../school'
import type { News, Order } from './worker'

export const TIMES = [{ limit: 15, label: 'Cepat', hint: '15 detik' }, { limit: 60, label: 'Normal', hint: '1 menit' }, { limit: 300, label: 'Teliti', hint: '5 menit' }]
/** Classes added later take part too, so the ones left out are kept. `from` is a draft, 0 for an empty timetable. */
export type Options = { skipped: number[]; from: number; limit: number }
/** `draft` is null as long as the result is not saved; `failed` says why. */
export type Result = { classes: number[] | null; seconds: number; placements: Placement[]; draft: number | null; failed: string }
type Run = {
  options: Options; setOptions: (options: Options) => void
  running: { progress: Progress | null; seconds: number; stopping: boolean } | null
  result: Result | null
  start: (base: Placement[]) => void
  stop: () => void
  /** Saves a result again that could not be saved. */
  keep: () => void
  clear: () => void
}
const Context = createContext<Run | null>(null)
export const useRun = () => useContext(Context)!

export function RunProvider({ children }: { children: ReactNode }) {
  const { state, change, refresh } = useSchool(), [step] = useStep(), worker = useRef<Worker | null>(null)
  const [options, setOptions] = useState<Options>({ skipped: [], from: 0, limit: 60 }), [running, setRunning] = useState<Run['running']>(null), [result, setResult] = useState<Result | null>(null)
  const open = useRef(step)
  useEffect(() => { open.current = step }, [step])
  const end = () => { worker.current?.terminate(); worker.current = null; setRunning(null) }
  useEffect(() => () => worker.current?.terminate(), [])

  async function saveResult(found: Result) {
    setResult({ ...found, failed: '' })
    try {
      const { result: { id, left }, state: { drafts } } = await change('addDraft', { placements: found.placements }), info = byId(drafts!, id)!
      // What was left out is not in the page's data yet; the saved draft is read again then.
      if (left) { toast.warning('Data sekolah berubah di tempat lain waktu jadwal dibuat. Pelajaran yang sudah tidak cocok dilepas dari jadwal.'); await refresh() }
      else queryClient.setQueryData(draftKey(info), { id, revision: info.revision, placements: found.placements })
      setResult({ ...found, draft: id, failed: '' })
      if (open.current !== 'buat') toast.success(`${info.name} sudah jadi. Hasilnya ada di langkah Buat jadwal.`)
    } catch (error) { setResult({ ...found, failed: error instanceof Error ? error.message : 'Gagal. Coba lagi.' }) }
  }
  function start(base: Placement[]) {
    end()
    const classes = options.skipped.some(id => byId(state.classes, id)) ? state.classes.map(({ id }) => id).filter(id => !options.skipped.includes(id)) : null
    const { bells, teachers, subjects, rooms, classes: all, sites, travel, times, lessons, rules } = state
    const order: Order = { school: { bells, teachers, subjects, rooms, classes: all, sites, travel, times, lessons, rules }, weights: weightsOf(state), seed: Math.floor(Math.random() * 2 ** 31), limit: options.limit, classes, base }
    const own = worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    own.onmessage = ({ data: { progress, seconds, placements } }: MessageEvent<News>) => {
      if (worker.current !== own) return
      if (!placements) return setRunning(now => now && { ...now, progress, seconds })
      end()
      void saveResult({ classes, seconds, placements, draft: null, failed: '' })
    }
    own.onerror = () => { if (worker.current === own) { end(); toast.error('Pembuatan jadwal berhenti karena kesalahan. Muat ulang halaman, lalu coba lagi.') } }
    own.postMessage(order)
    setResult(null)
    setRunning({ progress: null, seconds: 0, stopping: false })
    window.scrollTo(0, 0)
  }
  const stop = () => { worker.current?.postMessage('stop'); setRunning(now => now && { ...now, stopping: true }) }

  // Another page or another term ends the run; another step does not.
  const lost = running !== null || (result !== null && result.draft === null)
  const term = (search: string) => new URLSearchParams(search).get('semester')
  const blocker = useBlocker(({ currentLocation: now, nextLocation: next }) => lost && (now.pathname !== next.pathname || term(now.search) !== term(next.search)))
  useBeforeUnload(event => { if (lost) event.preventDefault() })
  return <Context value={{ options, setOptions, running, result, start, stop, keep: () => { if (result) void saveResult(result) }, clear: () => setResult(null) }}>{children}
    <ConfirmDialog open={blocker.state === 'blocked'} onOpenChange={next => { if (!next && blocker.state === 'blocked') blocker.reset() }} title={running ? 'Pembuatan jadwal masih berjalan.' : 'Hasilnya belum tersimpan.'} description="Kalau halaman ini ditinggalkan, hasilnya hilang." confirmLabel="Tinggalkan" cancelLabel="Tetap di sini" destructive onConfirm={() => { end(); setResult(null); blocker.proceed?.() }} />
  </Context>
}
