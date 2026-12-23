import { getSetting } from '@/features/settings/read'
import { actorOf, changing } from './access'
import { balance, monthTotals } from './book'
import { openingEntry } from './cash'
import { SEES, SETUP_STEPS, asRecord, invalid, isError, type AppError, type Area, type HomeData, type SetupState, type SetupStep } from './contract'
import { monthCounts } from './dues'
import { arrears, ledger, sumLeft } from './ledger'
import { upcoming } from './news'
import { groupsOf } from './ronda'
import declaration from './settings'
import { today } from './time'

// The dashboard and the first-run steps (SPEC 10). Dues come from memory (ledger.ts); the rest are totals and indexed counts.

const waiting = (sql: SqlStorage, table: 'proofs' | 'letters', status: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM bukuwarga_${table} WHERE status = ?`, status).one().n

function setup(sql: SqlStorage): SetupState | null {
  const skipped = new Set(sql.exec<{ step: string }>('SELECT step FROM bukuwarga_setup').toArray().map(row => row.step)), { types, houses } = ledger(sql)
  const done: Record<SetupStep, boolean> = {
    community: getSetting(sql, 'bukuwarga.name') !== declaration.settings['bukuwarga.name'].default,
    opening: !!openingEntry(sql), dues: types.length > 0, houses: houses.size > 0,
  }
  const state = Object.fromEntries(SETUP_STEPS.map(step => [step, done[step] ? 'done' : skipped.has(step) ? 'skipped' : 'open'])) as SetupState
  return Object.values(state).includes('open') ? state : null
}

export function home(sql: SqlStorage, userId: number): HomeData | AppError {
  const actor = actorOf(sql, userId)
  if (isError(actor)) return actor
  const now = today(sql), month = now.slice(0, 7), sees = (area: Area) => SEES[actor.role].includes(area), late = arrears(sql, now), totals = monthTotals(sql, month)
  return {
    cash: { balance: balance(sql), monthIn: totals.totalIn, monthOut: totals.totalOut },
    dues: { ...monthCounts(sql, month), arrears: [...late.values()].reduce((sum, items) => sum + sumLeft(items), 0), late: late.size },
    proofs: sees('proofs') ? waiting(sql, 'proofs', 'menunggu') : null,
    letters: sees('letters') ? waiting(sql, 'letters', 'diajukan') : null,
    events: sees('news') ? upcoming(sql, now) : null,
    ronda: sees('ronda') ? groupsOf(sql).filter(group => group.next === now) : null,
    setup: actor.role === 'admin' ? setup(sql) : null,
  }
}

/** `{ step }`: hides a step. It can still be finished on its own page. */
export function skipSetup(sql: SqlStorage, userId: number, value: unknown): { skipped: true } | AppError {
  const actor = changing(sql, userId, 'admin', 'dues'), { step } = asRecord(value)
  if (isError(actor)) return actor
  if (!SETUP_STEPS.includes(step as SetupStep)) return invalid('Langkah tidak dikenal.')
  sql.exec('INSERT OR IGNORE INTO bukuwarga_setup (step) VALUES (?)', step as string)
  return { skipped: true }
}
