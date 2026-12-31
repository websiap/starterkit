/** @jsxImportSource react */
// All classes: a row for each, days and periods across. Grouped by bell pattern, because their times differ.
import { useEffect, useMemo, useRef } from 'react'
import { lanes, type Place } from '../../board'
import { clock } from '../../bells'
import { openDays, periodsOf } from '../../data'
import { DAY_NAMES, type Timetable } from '../../rules'
import { cn } from '@/ui/utils'
import { useSchool } from '../school'
import { fullText, type Label } from './labels'
import { Target, Tile } from './Tile'

export type ViewProps = { timetable: Timetable; labels: Label[]; bad: Map<number, string>; picked: number | null; places: Place[] }
const NAME = 76, PERIOD = 46, ROW = 44

export function Everything({ timetable, labels, bad, picked, places, onClass }: ViewProps & { onClass: (id: number) => void }) {
  const { state } = useSchool(), { model } = timetable, box = useRef<HTMLDivElement>(null)
  const sections = useMemo(() => state.bells.flatMap(bell => {
    const columns = openDays(state).flatMap(day => periodsOf(bell, day).map((period, i, all) => ({ day, n: i + 1, start: period.start, last: i === all.length - 1, pause: i < all.length - 1 && all[i + 1]!.start > period.end })))
    const classes = state.classes.filter(item => item.bell === bell.id)
    return classes.length && columns.length ? [{ bell, classes, columns, at: new Map(columns.map(({ day, n }, i) => [`${day} ${n}`, i])), days: openDays(state).flatMap(day => { const count = periodsOf(bell, day).length; return count ? [{ day, count }] : [] }) }] : []
  }), [state])
  const rows = useMemo(() => {
    const found = new Map<number, { b: number; start: number; end: number }[]>()
    timetable.at.forEach((s, b) => {
      const spot = model.blocks[b]!.spots[s]
      if (spot) for (const id of labels[b]!.classIds) { const row = found.get(id) ?? []; row.push({ b, start: spot.day * 1440 + spot.start, end: spot.day * 1440 + spot.end }); found.set(id, row) }
    })
    return found
  }, [timetable, model, labels])

  // The row of a chosen lesson comes into view, also when it was chosen in the tray.
  const own = picked === null ? null : labels[picked]!.classIds[0]!
  useEffect(() => {
    const frame = box.current, row = frame?.querySelector<HTMLElement>(`[data-class="${own}"]`)
    if (!frame || !row) return
    const { top, bottom } = row.getBoundingClientRect(), view = frame.getBoundingClientRect(), low = Math.min(view.bottom, window.innerHeight - 100)
    if (top < view.top + 40 || bottom > low) frame.scrollBy({ top: top - (view.top + low) / 2 })
  }, [own])

  const x = (i: number) => `${NAME + i * PERIOD + 1}px`
  return <div ref={box} data-scroll className="relative isolate overflow-auto rounded-xl border bg-card [contain:inline-size] [scroll-padding:52px_20px_20px_96px]" style={{ maxHeight: 'max(20rem, calc(100svh - 15rem))' }}>
    {sections.map(({ bell, classes, columns, at, days }) => <section key={bell.id} aria-label={`Pola jam ${bell.name}`} className="relative" style={{ width: NAME + columns.length * PERIOD }}>
      <div className="sticky top-0 z-[8] h-11 border-b bg-muted">
        <div className="sticky left-0 z-[9] flex h-full items-center border-r bg-muted px-2 text-xs font-semibold" style={{ width: NAME }}><span className="truncate">{bell.name}</span></div>
        {days.map(({ day, count }) => <div key={day} className="absolute top-0 border-r-2 border-r-muted-foreground/60" style={{ left: NAME + at.get(`${day} 1`)! * PERIOD, width: count * PERIOD }}><span className="sticky inline-block px-2 pt-0.5 text-xs font-semibold" style={{ left: NAME }}>{DAY_NAMES[day]}</span></div>)}
        {columns.map(({ day, n, start }, i) => <div key={`${day} ${n}`} className="absolute bottom-0.5 text-center text-[10px] leading-tight text-muted-foreground tabular-nums" style={{ left: NAME + i * PERIOD, width: PERIOD }}><b className="text-foreground">{n}</b> <span className="opacity-80">{clock(start)}</span></div>)}
      </div>
      <div aria-hidden className="pointer-events-none absolute top-11 bottom-0">{columns.map(({ last, pause }, i) => <div key={i} className={cn('absolute inset-y-0 border-r', last ? 'border-r-2 border-r-muted-foreground/60' : pause && 'border-r-2 border-r-input')} style={{ left: NAME + i * PERIOD, width: PERIOD }} />)}</div>
      {classes.map(({ id, name }) => {
        const mine = picked !== null && labels[picked]!.classIds.includes(id)
        return <div key={id} data-class={id} className="relative border-b" style={{ height: ROW }}>
          <button type="button" className="sticky left-0 z-[7] h-full truncate border-r bg-card px-2 text-left text-sm font-medium hover:underline" style={{ width: NAME }} title={`Lihat ${name} saja`} onClick={() => onClass(id)}>{name}</button>
          {lanes(rows.get(id) ?? []).map(({ item: { b }, lane, lanes }) => {
            const spot = timetable.spotOf(b)!, { length, fixed } = model.blocks[b]!, label = labels[b]!, long = length > 1
            return <Tile key={b} b={b} hue={label.hue} text={fullText(timetable, label, b)} problem={bad.get(b) ?? ''} top={long ? label.subject : label.code} under={long ? label.short : label.codes}
              picked={picked === b} locked={timetable.pinned[b] === 1} fixed={fixed !== null} missing={label.missing} faded={mine}
              x={x(at.get(`${spot.day} ${spot.period}`)!)} y={`${2 + lane * (ROW - 5) / lanes}px`} w={`${Math.min(length, columns.length) * PERIOD - 3}px`} h={`${(ROW - 5) / lanes}px`} />
          })}
          {mine && places.map(({ s, kind, text }) => { const { day, period } = model.blocks[picked]!.spots[s]!; return <Target key={s} s={s} kind={kind} text={`${DAY_NAMES[day]} jam ${period}: ${text}`} x={x(at.get(`${day} ${period}`)!)} y="2px" w={`${PERIOD - 3}px`} h={`${ROW - 5}px`} /> })}
        </div>
      })}</section>)}
  </div>
}
