/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Hourglass, Timer } from 'lucide-react'
import type { TodayStatus } from '@/features/attendance/contract'
import type { OvertimeToday } from '@/features/overtime/contract'
import { Button } from '@/ui/components/button'
import { formatMinutes } from '../hours'
import { clock, dayOf, duration, longDate, shortDate, weekdayClock } from './format'
import { overtimeStepOf, stepOf } from './punch-state'

type State = 'done' | 'now' | 'later' | 'waiting'
const STATES: Record<State, { label: string; dot: string }> = {
  done: { label: 'Selesai', dot: 'border-green-700 bg-green-700 text-white dark:border-green-500 dark:bg-green-500 dark:text-black' },
  now: { label: 'Langkah sekarang', dot: 'border-primary bg-primary/10 text-primary' },
  waiting: { label: 'Menunggu persetujuan admin', dot: 'border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-500 dark:bg-amber-950 dark:text-amber-200' },
  later: { label: 'Belum', dot: 'border-border bg-card text-muted-foreground' },
}

function Step({ number, title, state, children }: { number: number; title: string; state: State; children: ReactNode }) {
  return <li className="group relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
    <span className={`absolute top-7 bottom-0 left-[0.8125rem] w-0.5 group-last:hidden ${state === 'done' ? 'bg-green-700 dark:bg-green-500' : 'bg-border'}`} aria-hidden />
    <span className={`relative grid size-7 place-items-center rounded-full border-2 text-xs font-bold ${STATES[state].dot}`} aria-hidden>{state === 'done' ? <Check className="size-4" /> : state === 'waiting' ? <Hourglass className="size-3.5" /> : number}</span>
    <div className="min-w-0 space-y-1 pt-0.5">
      <h3 className={`font-semibold ${state === 'later' ? 'text-muted-foreground' : ''}`}>{title}<span className="sr-only"> ({STATES[state].label})</span></h3>
      {children}
    </div>
  </li>
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>

/** A punch that was sent to an admin and does not count yet. */
const Sent = ({ at }: { at: string }) => <p className="tabular-nums"><strong>{at}</strong> <span className="text-sm text-amber-800 dark:text-amber-300">Menunggu persetujuan admin</span></p>

/**
 * The working day as steps: check-in, check-out, and overtime when there is any. `action` is the one primary button of the screen
 * (with its blocker and location line); it sits in the step it belongs to. Around midnight the day may be yesterday's or
 * tomorrow's: the title then names the shift's date, and the times their weekday. A punch that waits for an admin says so.
 */
export function DayCard({ today, overtime: extraToday, now, action }: { today: TodayStatus; overtime: OvertimeToday | undefined; now: number; action: ReactNode }) {
  const { record, timezone, waiting } = today
  const overtime = extraToday?.record ?? null
  const sentOvertime = extraToday?.waiting.finish ?? extraToday?.waiting.start ?? null
  const shift = today.employee?.shift
  const step = stepOf(today)
  const date = record?.date ?? waiting.check_in?.date ?? today.work_date
  const sentOut = waiting.check_out ?? waiting.check_in?.closing ?? null
  const other = date !== today.date
  const at = (iso: string) => (other ? weekdayClock(timezone) : clock(timezone)).format(new Date(iso))
  const extra = overtimeStepOf(step, overtime, sentOvertime !== null)

  return <section className="rounded-3xl bg-card p-5 shadow-sm" aria-labelledby="day-title">
    <div className="mb-4">
      <h2 id="day-title" className="text-lg font-bold">{other ? `Shift ${longDate.format(dayOf(date))}` : 'Hari ini'}</h2>
      {shift && <Muted>{shift.name}, {shift.start_time}–{shift.end_time}</Muted>}
      {other && (step === 'check-in' || step === 'check-out') && <p className="mt-1 text-sm">{step === 'check-in' ? 'Check-in' : 'Check-out'} sekarang dicatat untuk shift ini.</p>}
    </div>
    <ol>
      <Step number={1} title="Check-in" state={record ? 'done' : waiting.check_in ? 'waiting' : 'now'}>
        {record ? <>
          <p className="tabular-nums"><strong>{at(record.check_in_at)}</strong>{' '}<span className={`text-sm ${record.late ? 'text-destructive' : 'text-green-700 dark:text-green-400'}`}>{record.late ? `Terlambat ${formatMinutes(record.late_min)}` : 'Tepat waktu'}</span></p>
          {record.location_name && <Muted>{record.location_name}</Muted>}
        </> : waiting.check_in ? <Sent at={at(waiting.check_in.at)} /> : <>{shift && !today.day_off && <Muted>Shift mulai pukul {shift.start_time}</Muted>}<div className="pt-2">{action}</div></>}
      </Step>
      <Step number={2} title="Check-out" state={step === 'done' ? 'done' : step === 'check-out' ? 'now' : sentOut ? 'waiting' : 'later'}>
        {step === 'done' && record?.check_out_at ? <>
          <p className="tabular-nums"><strong>{at(record.check_out_at)}</strong> <span className="text-sm text-muted-foreground">{duration(record.check_in_at, record.check_out_at)}</span></p>
          {(record.early_min > 0 || record.overtime_min > 0) && <Muted>{[record.early_min > 0 && `Pulang cepat ${formatMinutes(record.early_min)}`, record.overtime_min > 0 && `Lembur ${formatMinutes(record.overtime_min)}`].filter(Boolean).join(' · ')}</Muted>}
        </> : step === 'check-out' && !record ? <div className="pt-2">{action}</div>
          : step === 'waiting' && sentOut ? <Sent at={at(sentOut.at)} />
          : step === 'check-out' && record ? <><Muted>{shift && !today.record_day_off ? `Shift selesai pukul ${shift.end_time} · sudah ` : 'Sudah '}{duration(record.check_in_at, now)}</Muted><div className="pt-2">{action}</div></>
          : <Muted>Terbuka setelah check-in</Muted>}
      </Step>
      <Step number={3} title="Lembur insidental" state={extra === 'done' ? 'done' : extra === 'waiting' ? 'waiting' : extra === 'running' ? 'now' : 'later'}>
        {extra === 'running' && overtime?.start_at ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm">
          <span className="flex items-center gap-2 font-medium tabular-nums"><Timer className="size-4 text-primary" aria-hidden />Berjalan {duration(overtime.start_at, now)}</span>
          <Button variant="outline" size="sm" asChild><Link to="/app/overtime">Buka lembur</Link></Button>
        </div>
          : extra === 'waiting' && sentOvertime ? <><Sent at={clock(timezone).format(new Date(sentOvertime.at))} />{extraToday?.waiting.start && !extraToday.waiting.start.closing && <Button variant="outline" size="sm" className="mt-1" asChild><Link to="/app/overtime">Buka lembur</Link></Button>}</>
          : extra === 'done' && overtime?.start_at && overtime.end_at ? <p className="tabular-nums"><strong>{clock(timezone).format(new Date(overtime.start_at))}–{clock(timezone).format(new Date(overtime.end_at))}</strong> <span className="text-sm text-muted-foreground">{duration(overtime.start_at, overtime.end_at)}</span></p>
          : extra === 'offer' ? <><Muted>Hanya jika diminta atasan.</Muted><Button variant="outline" size="sm" className="mt-1" asChild><Link to="/app/overtime">Mulai lembur</Link></Button></>
          : <Muted>Jika ada. Bisa dimulai kapan saja di menu Lembur.</Muted>}
      </Step>
    </ol>
  </section>
}

/** After a night shift the card already offers tonight's check-in: this says the last one is complete. */
export function PreviousShift({ previous, timezone }: { previous: NonNullable<TodayStatus['previous']>; timezone: TodayStatus['timezone'] }) {
  const at = (iso: string) => weekdayClock(timezone).format(new Date(iso))
  return <div className="flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-300" role="status">
    <Check className="mt-0.5 size-5 shrink-0" aria-hidden />
    <div><p className="font-semibold">Shift {shortDate.format(dayOf(previous.date))} sudah lengkap.</p><p className="tabular-nums">{at(previous.check_in_at)} – {at(previous.check_out_at)}</p></div>
  </div>
}
