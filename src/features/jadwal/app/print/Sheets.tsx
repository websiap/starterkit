/** @jsxImportSource react */
// The sheets themselves: the week of one class, teacher, or room, the large table of all classes, and its codes.
import { clock } from '../../bells'
import { lanes } from '../../board'
import type { DraftInfo, State } from '../../contract'
import { byId, periodsOf, sum } from '../../data'
import { DAY_NAMES, type Timetable } from '../../rules'
import { roomNames, type Label } from '../board/labels'
import { unplaced } from '../../check'
import { Letterhead } from './Paper'
import { WIDE, weekOf, type Kind, type Page } from './pages'

export type Print = { state: State; timetable: Timetable; labels: Label[]; info: DraftInfo; colored: boolean }
const fill = (hue: number, colored: boolean) => (colored ? `hsl(${hue} 65% 91%)` : '#fff')
const teachersOf = (label: Label) => (label.missing ? 'Belum ada guru' : label.teacherIds.length ? label.teachers : '')
const percent = (n: number) => `${n * 100}%`

const TITLE = { class: 'Jadwal kelas', teacher: 'Jadwal mengajar', room: 'Jadwal ruang' }
const AXIS = 13, LINE = 3.3, TALL = 228, MOST = 0.6 // millimetres; MOST per minute, so a short day does not fill the page with air

/** One sheet for one class, teacher, or room. Lessons stand by the clock and share the height there is, so it always fits. */
export function WeekSheet({ state, timetable, labels, info, colored, kind, item }: Print & { kind: Kind; item: { id: number; name: string } }) {
  const { model } = timetable, { own, days, bell, from, to } = weekOf(state, timetable, kind, item.id), span = to - from, scale = Math.min(MOST, TALL / span)
  const left = unplaced(timetable).filter(b => (kind === 'class' ? labels[b]!.classIds : kind === 'teacher' ? labels[b]!.teacherIds : []).includes(item.id))
  const head = kind === 'class' ? byId(state.teachers, byId(state.classes, item.id)!.teacher) : undefined, hours = sum(own.map(({ b }) => model.blocks[b]!.length))
  const place = (start: number, end: number) => ({ top: percent((start - from) / span), height: percent((end - start) / span) })
  const longest = bell && days.reduce((a, b) => (periodsOf(bell, b).length > periodsOf(bell, a).length ? b : a))
  const marks = bell ? periodsOf(bell, longest!).map(({ start }, i) => ({ start, number: i + 1 })) : Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, i) => ({ start: from + i * 60, number: 0 })).filter(({ start }) => start < to)
  return <section className="sheet"><Letterhead state={state} info={info} title={`${TITLE[kind]} ${item.name}`} note={[`${hours} jam seminggu`, head && `Guru kelas: ${head.name}`].filter(Boolean).join(' · ')} />
    <div className="flex border border-black bg-[#eee] text-center text-[9pt] font-bold" style={{ paddingLeft: `${AXIS}mm` }}>{days.map(day => <div key={day} className="min-w-0 flex-1 border-l border-black py-[1mm]">{DAY_NAMES[day]}</div>)}</div>
    <div className="flex min-h-0 flex-1 border-x border-b border-black" style={{ maxHeight: `${span * scale}mm` }}>
      <div className="relative shrink-0" style={{ width: `${AXIS}mm` }}>{marks.map(({ start, number }) => <div key={start} className="absolute inset-x-0 border-t border-[#bbb] pt-[0.5mm] text-center text-[7pt] tabular-nums" style={{ top: percent((start - from) / span) }}>{number > 0 && <b className="text-[8.5pt]">{number} </b>}{number > 0 && 40 * scale > 7 && <br />}{clock(start)}</div>)}</div>
      {days.map(day => <div key={day} className="relative min-w-0 flex-1 border-l border-black">
        {marks.map(({ start }) => <i key={start} className="absolute inset-x-0 border-t border-[#ddd]" style={{ top: percent((start - from) / span) }} />)}
        {bell && (bell.days[day] ?? []).filter(entry => entry.kind === 'other' && entry.start >= from && entry.end <= to).map(({ start, end, label }) => <div key={start} className="absolute inset-x-0 flex items-center justify-center overflow-hidden bg-[#eee] text-[7pt]" style={place(start, end)}><span className="truncate">{label || 'Istirahat'}</span></div>)}
        {lanes(own.filter(block => block.day === day)).map(({ item: { b, start, end }, lane, lanes }) => {
          const label = labels[b]!, teachers = teachersOf(label), rooms = kind === 'room' ? '' : roomNames(timetable, b), who = kind === 'class' ? teachers : kind === 'teacher' ? label.classes : [label.classes, teachers].filter(Boolean).join(', ')
          const lines = Math.floor(((end - start) * scale - 1) / LINE), time = `${clock(start)}–${clock(end)}`, under = [who, rooms].filter(Boolean).join(' · ')
          return <div key={b} className="absolute flex flex-col items-center justify-center overflow-hidden border border-[#555] px-[0.7mm] text-center text-[7.5pt]" style={{ ...place(start, end), left: percent(lane / lanes), width: percent(1 / lanes), background: fill(label.hue, colored) }}>
            {lines >= 4 ? <><span className="text-[7pt] tabular-nums">{time}</span><b className="line-clamp-2 text-[8.5pt]">{label.subject}</b>{who && <span style={clamp(lines - 3)}>{who}</span>}{rooms && <span className="max-w-full truncate">{rooms}</span>}</>
              : lines === 3 ? <><span className="text-[7pt] tabular-nums">{time}</span><b className="max-w-full truncate">{label.subject}</b><span className="max-w-full truncate">{under}</span></>
              : lines === 2 ? <><b className="max-w-full truncate">{label.subject}</b><span className="max-w-full truncate text-[7pt]">{under}</span></>
              : <span className="max-w-full truncate text-[6.5pt] leading-none"><b>{label.subject}</b> {under}</span>}</div>
        })}</div>)}
    </div>
    {left.length > 0 && <p className="mt-[2mm] line-clamp-2 shrink-0 text-[8pt]"><b>Belum mendapat tempat:</b> {left.map(b => `${labels[b]!.subject}${kind === 'teacher' ? ` ${labels[b]!.classes}` : ''} (${model.blocks[b]!.length} jam)`).join(', ')}</p>}
  </section>
}
const clamp = (lines: number): React.CSSProperties => ({ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: Math.max(1, lines), overflow: 'hidden' })

/** One sheet of the large table: some days and some classes. Long lessons have names, short ones codes. */
export function TableSheet({ state, timetable, labels, info, colored, page: { days, period, sections }, number, count }: Print & { page: Page; number: number; count: number }) {
  const { model } = timetable, part = days.length > 1 ? `${DAY_NAMES[days[0]!]}–${DAY_NAMES[days.at(-1)!]}` : DAY_NAMES[days[0]!]
  return <section className="sheet"><div className="shrink-0 overflow-hidden" style={{ height: `${WIDE.top}mm` }}><Letterhead state={state} info={info} title="Jadwal semua kelas" note={`${part}${count > 1 ? ` · lembar ${number} dari ${count}` : ''}`} /></div>
    {sections.map(({ bell, classes }) => {
      const columns = days.flatMap(day => periodsOf(bell, day).map((entry, i, all) => ({ day, n: i + 1, start: entry.start, last: i === all.length - 1 }))), at = new Map(columns.map(({ day, n }, i) => [`${day} ${n}`, i])), x = (i: number) => `${WIDE.name + i * period}mm`
      return <div key={bell.id} className="relative shrink-0" style={{ width: `${WIDE.name + columns.length * period}mm`, height: `${WIDE.head + classes.length * WIDE.row}mm` }}>
        <div className="absolute inset-x-0 top-0 bg-[#eee]" style={{ height: `${WIDE.head}mm` }}><b className="absolute bottom-[0.8mm] left-[1mm] truncate text-[7.5pt]" style={{ maxWidth: `${WIDE.name - 2}mm` }}>{sections.length > 1 || state.bells.length > 1 ? bell.name : 'Kelas'}</b>
          {columns.map(({ day, n, start }, i) => <div key={i}>{n === 1 && <b className="absolute top-[0.6mm] text-[8.5pt]" style={{ left: `calc(${x(i)} + 1mm)` }}>{DAY_NAMES[day]}</b>}<span className="absolute bottom-[0.5mm] text-center text-[6pt] leading-[1.1] tabular-nums" style={{ left: x(i), width: `${period}mm` }}><b className="text-[7pt]">{n}</b><br />{clock(start)}</span></div>)}</div>
        {classes.map((item, row) => <div key={item.id} className="absolute inset-x-0 border-t border-black" style={{ top: `${WIDE.head + row * WIDE.row}mm`, height: `${WIDE.row}mm` }}><b className="absolute inset-y-0 left-[1mm] flex items-center text-[8pt]" style={{ width: `${WIDE.name - 1.5}mm` }}><span className="truncate">{item.name}</span></b>
          {lanes(rowOf(timetable, labels, item.id, days)).map(({ item: { b }, lane, lanes }) => {
            const spot = timetable.spotOf(b)!, { length } = model.blocks[b]!, label = labels[b]!, long = length * period > 15
            return <div key={b} className="absolute flex flex-col items-center justify-center overflow-hidden border-x border-[#777] px-[0.3mm] text-center text-[6.5pt] leading-[1.15]" style={{ left: x(at.get(`${spot.day} ${spot.period}`)!), width: `${length * period}mm`, top: percent(lane / lanes), height: percent(1 / lanes), background: fill(label.hue, colored) }}>
              <b className="max-w-full truncate text-[7pt]">{long ? label.subject : label.code}</b><span className="max-w-full truncate">{long ? label.short : label.codes}</span></div>
          })}</div>)}
        {columns.map(({ last }, i) => <i key={i} className={last ? 'absolute bottom-0 border-r-2 border-black' : 'absolute bottom-0 border-r border-[#bbb]'} style={{ left: x(i), width: `${period}mm`, top: `${WIDE.head / 2}mm`, zIndex: last ? 1 : -1 }} />)}
        <i className="absolute inset-y-0 border-r-2 border-black" style={{ left: 0, width: `${WIDE.name}mm` }} />
        {/* The frame lies on top: a border would take its own room from the rows. */}
        <i className="absolute inset-0 z-1 border border-black" />
      </div>
    })}</section>
}
function rowOf(timetable: Timetable, labels: Label[], id: number, days: number[]) {
  return labels.flatMap((label, b) => { const spot = label.classIds.includes(id) ? timetable.spotOf(b) : null; return spot && days.includes(spot.day) ? [{ b, start: spot.day * 1440 + spot.start, end: spot.day * 1440 + spot.end }] : [] })
}

/** What the codes of the large table mean. It may need more than one page, so it has no fixed height. */
export function CodeSheet({ state, timetable, labels, info }: Print) {
  const placed = labels.filter((_, b) => timetable.at[b]! >= 0), teachers = new Set(placed.flatMap(({ teacherIds }) => teacherIds)), subjects = new Set(placed.map(({ code }) => code))
  const list = (title: string, items: { id: number; name: string; code: string }[]) => <div className="mb-[4mm]"><h3 className="mb-[1mm] text-[10pt] font-bold">{title}</h3><ul className="codes columns-4 gap-[6mm]">{items.map(({ id, name, code }) => <li key={id} className="flex gap-[2mm] break-inside-avoid"><b className="w-[13mm] shrink-0">{code}</b><span className="min-w-0 truncate">{name}</span></li>)}</ul></div>
  return <section><Letterhead state={state} info={info} title="Arti kode" note="Untuk tabel jadwal semua kelas" />{list('Mapel', state.subjects.filter(({ code }) => subjects.has(code)))}{list('Guru', state.teachers.filter(({ id }) => teachers.has(id)))}</section>
}
