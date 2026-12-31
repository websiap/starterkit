/** @jsxImportSource react */
// What the board shows of a timetable: all classes, or one class, teacher, or room, or the teachers' week. The address
// keeps it (`?draf=`, `?lihat=`, `?pilih=`).
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { TabsList, TabsTrigger } from '@/ui/components/tabs'
import { useIsMobile } from '@/ui/use-mobile'
import type { DraftInfo, State } from '../../contract'
import { byId } from '../../data'
import { SELECT } from '../bits'
import { Terms } from '../guide/Terms'
import { useSchool } from '../school'
import type { Kind } from './Calendar'

export type View = 'all' | Kind | 'recap'
const VIEWS: [View, string, string][] = [['all', 'semua', 'Semua'], ['class', 'kelas', 'Kelas'], ['teacher', 'guru', 'Guru'], ['room', 'ruang', 'Ruang'], ['recap', 'rekap', 'Rekap guru']]

/** `state` is the data the timetable is shown with. */
export function useView(state: State, id: number) {
  const [params, setParams] = useSearchParams(), phone = useIsMobile(), lists = { class: state.classes, teacher: state.teachers, room: state.rooms }
  const wanted = VIEWS.find(([, name]) => name === params.get('lihat'))?.[0] ?? (phone ? 'class' : 'all')
  const view: View = wanted === 'all' || wanted === 'recap' || lists[wanted].length ? wanted : 'all', kind = view === 'all' || view === 'recap' ? null : view
  return {
    view, kind, lists, who: kind && (byId(lists[kind] as { id: number }[], Number(params.get('pilih'))) ?? lists[kind][0]!).id,
    show: (next: View, who?: number) => setParams(now => { now.set('draf', String(id)); now.set('lihat', VIEWS.find(([key]) => key === next)![1]); if (who) now.set('pilih', String(who)); else now.delete('pilih'); return now }, { replace: true }),
    /** The view in the words of the address. */
    word: VIEWS.find(([key]) => key === view)![1],
    open: (next: string) => setParams(now => { now.set('draf', next); return now }),
  }
}

const GROUPS = [['draft', 'Draf'], ['published', 'Terbit'], ['archived', 'Arsip']] as const
/** The timetable, the view, and who; `children` are the tools at the end. Inside `Tabs` with the view as its value. */
export function ViewBar({ at: { view, kind, who, lists, show, open }, info, children }: { at: ReturnType<typeof useView>; info: DraftInfo; children: ReactNode }) {
  const { state: { drafts, terms } } = useSchool()
  return <div className="flex flex-wrap items-center gap-2">
    <select aria-label="Jadwal" className={`${SELECT} w-full bg-card font-medium sm:w-44`} value={info.id} onChange={event => open(event.target.value)}>{GROUPS.map(([status, label]) => { const own = drafts.filter(item => item.status === status); return own.length > 0 && <optgroup key={status} label={label}>{own.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</optgroup> })}</select>
    <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">{VIEWS.map(([id, , label]) => <TabsTrigger key={id} value={id} className="px-2" disabled={id !== 'all' && id !== 'recap' && !lists[id].length}>{label}</TabsTrigger>)}</TabsList>
    {kind && <select aria-label="Yang ditampilkan" className={`${SELECT} w-full bg-card sm:w-48`} value={who!} onChange={event => show(view, Number(event.target.value))}>{lists[kind].map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}
    <div className="flex w-full flex-wrap items-center gap-1 sm:ml-auto sm:w-auto">{children}{terms.length > 1 && <Terms />}</div>
  </div>
}
