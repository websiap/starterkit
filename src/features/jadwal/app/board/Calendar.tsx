/** @jsxImportSource react */
// One class, teacher, or room: days across and the clock down, so lessons of other bell patterns stand right too.
import { useMemo } from 'react'
import { lanes } from '../../board'
import { clock } from '../../bells'
import { byId, marksOf, openDays, periodsOf } from '../../data'
import { DAY_NAMES } from '../../rules'
import { useSchool } from '../school'
import type { ViewProps } from './Everything'
import { fullText, type Label } from './labels'
import { Target, Tile } from './Tile'

export type Kind = 'class' | 'teacher' | 'room'
/** Whether a lesson belongs to the class, teacher, or room that is shown; a room also has those that may be held in it. */
export const belongs = (label: Label, kind: Kind, id: number) => (kind === 'class' ? label.classIds : kind === 'teacher' ? label.teacherIds : label.roomIds).includes(id)
const AXIS = 38, SCALE = 1.35

export function Calendar({ kind, id, timetable, labels, bad, picked, places }: ViewProps & { kind: Kind; id: number }) {
  const { state } = useSchool(), { model } = timetable, days = openDays(state), shown = picked !== null && belongs(labels[picked]!, kind, id)
  const own = useMemo(() => {
    const owner = model.owners.findIndex(item => item.kind === kind && item.id === id)
    return model.blocks.flatMap((block, b) => {
      const spot = timetable.spotOf(b)
      return spot && (kind === 'room' ? timetable.room[b] === owner || block.held.includes(owner) : belongs(labels[b]!, kind, id)) ? [{ b, day: spot.day, start: spot.start, end: spot.end }] : []
    })
  }, [timetable, model, labels, kind, id])
  const klass = kind === 'class' ? byId(state.classes, id) : undefined, bell = klass && byId(state.bells, klass.bell)!
  // Only the hours of the patterns in use: a class in the afternoon does not start at 07.00.
  const used = bell ? [bell] : state.bells.filter((_, i) => own.some(({ b }) => model.blocks[b]!.bell === i) || (shown && model.blocks[picked]!.bell === i))
  const times = (used.length ? used : state.bells).flatMap(item => Object.values(item.days).flat()), from = Math.min(...times.map(({ start }) => start)), to = Math.max(...times.map(({ end }) => end))
  const y = (minutes: number) => (minutes - from) * SCALE + 8, share = `(100% - ${AXIS}px) / ${days.length}`
  const box = (day: number, start: number, end: number, lane = 0, lanes = 1) => ({ x: `calc(${AXIS + 1}px + ${share} * ${days.indexOf(day) + lane / lanes})`, w: `calc(${share} / ${lanes} - 3px)`, y: `${y(start) + 1}px`, h: `${(end - start) * SCALE - 2}px` })
  const css = ({ x, y, w, h }: ReturnType<typeof box>) => ({ left: x, top: y, width: w, height: h })
  const hours = Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, i) => from + i * 60).filter(minutes => minutes <= to - 15)
  const longest = bell && days.reduce((a, b) => (periodsOf(bell, b).length > periodsOf(bell, a).length ? b : a))
  return <div className="rounded-xl border bg-card">
    <div className="sticky top-14 z-[9] flex rounded-t-xl border-b bg-muted" style={{ paddingLeft: AXIS }}>{days.map(day => <div key={day} className="min-w-0 flex-1 truncate border-l py-1.5 text-center text-xs font-semibold"><span className="md:hidden">{DAY_NAMES[day]!.slice(0, 3)}</span><span className="max-md:hidden">{DAY_NAMES[day]}</span></div>)}</div>
    <div className="relative isolate" style={{ height: y(to) + 8 }}>
      {days.map((day, i) => <div key={day} aria-hidden className="absolute inset-y-0 border-l" style={{ left: `calc(${AXIS}px + ${share} * ${i})` }} />)}
      {bell ? periodsOf(bell, longest!).map(({ start }, i) => <div key={start} className="absolute left-0 text-center text-[10px] leading-tight text-muted-foreground tabular-nums" style={{ top: y(start) + 4, width: AXIS }}><b className="block text-xs text-foreground">{i + 1}</b>{clock(start)}</div>)
        : hours.map(minutes => <div key={minutes} className="absolute right-0 left-0 border-t" style={{ top: y(minutes) }}><span className="bg-card px-0.5 text-[10px] text-muted-foreground tabular-nums">{clock(minutes)}</span></div>)}
      {bell && days.flatMap(day => (bell.days[day] ?? []).filter(entry => entry.kind === 'other').map(({ start, end, label }) => <div key={`${day} ${start}`} className="absolute flex items-center justify-center overflow-hidden rounded bg-muted text-[10px] text-muted-foreground" style={css(box(day, start, end))}><span className="truncate max-md:sr-only">{label || 'Istirahat'}</span></div>))}
      {marksOf(state, kind, id).flatMap(({ day, start, end, mark }, i) => (mark === 'no' && days.includes(day) && start < to && from < end ? [<div key={i} className="absolute flex justify-center overflow-hidden rounded bg-[repeating-linear-gradient(135deg,var(--muted)_0_5px,transparent_5px_10px)] pt-1 text-[10px] text-muted-foreground" style={css(box(day, Math.max(from, start), Math.min(to, end)))}>Tidak bisa</div>] : []))}
      {days.flatMap(day => lanes(own.filter(item => item.day === day))).map(({ item: { b, day, start, end }, lane, lanes }) => {
        const label = labels[b]!, site = kind === 'teacher' && state.sites.length > 1 ? timetable.siteNames(b) : ''
        return <Tile key={b} b={b} hue={label.hue} text={fullText(timetable, label, b)} problem={bad.get(b) ?? ''} top={label.subject} small={label.code} more={clock(start)} under={[kind === 'class' ? label.short : label.classes, site].filter(Boolean).join(' · ')}
          picked={picked === b} locked={timetable.pinned[b] === 1} fixed={model.blocks[b]!.fixed !== null} missing={label.missing} faded={shown} {...box(day, start, end, lane, lanes)} />
      })}
      {shown && places.map(({ s, kind, text }) => { const { day, period } = model.blocks[picked]!.spots[s]!, { start, end } = periodsOf(state.bells[model.blocks[picked]!.bell]!, day)[period - 1]!; return <Target key={s} s={s} kind={kind} text={`${DAY_NAMES[day]} jam ${period}: ${text}`} {...box(day, start, end)} /> })}
      {!own.length && !shown && <p className="absolute inset-x-0 top-1/3 text-center text-sm text-muted-foreground">Belum ada pelajaran di sini.</p>}
    </div>
  </div>
}
