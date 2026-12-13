// Server-side natural date resolver (Indonesian & English) for Cal.com appointment scheduling.
// Prevents LLM weekday-to-ISO miscalculations.

const WEEKDAYS: Record<string, number> = {
  // Indonesian
  minggu: 0,
  ahad: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  sabtu: 6,
  // English
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
}

const WEEKDAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

/** Current calendar date `YYYY-MM-DD` in the given IANA timezone. */
export function todayInTz(timeZone = 'Asia/Jakarta', now = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(now))
    const y = parts.find(p => p.type === 'year')?.value ?? '2026'
    const m = parts.find(p => p.type === 'month')?.value ?? '01'
    const d = parts.find(p => p.type === 'day')?.value ?? '01'
    return `${y}-${m}-${d}`
  } catch {
    return new Date(now).toISOString().slice(0, 10)
  }
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days))
  return dt.toISOString().slice(0, 10)
}

function weekdayOf(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()
}

export type ResolvedDate =
  | { ok: true; date: string; weekday: string }
  | { ok: false; error: 'unparseable_date' }

export function resolveDateInput(raw: string, opts: { timeZone?: string; now?: number } = {}): ResolvedDate {
  const text = raw.trim().toLowerCase()
  if (!text) return { ok: false, error: 'unparseable_date' }

  const today = todayInTz(opts.timeZone ?? 'Asia/Jakarta', opts.now)

  // Explicit YYYY-MM-DD
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) {
    const dt = new Date(`${isoMatch[0]}T00:00:00Z`)
    if (Number.isNaN(dt.getTime())) return { ok: false, error: 'unparseable_date' }
    return { ok: true, date: isoMatch[0], weekday: WEEKDAY_NAMES_ID[dt.getUTCDay()]! }
  }

  if (text.includes('hari ini') || text === 'today') {
    return { ok: true, date: today, weekday: WEEKDAY_NAMES_ID[weekdayOf(today)]! }
  }
  if (text.includes('lusa') || text.includes('day after tomorrow')) {
    const d = addDays(today, 2)
    return { ok: true, date: d, weekday: WEEKDAY_NAMES_ID[weekdayOf(d)]! }
  }
  if (text.includes('besok') || text === 'tomorrow') {
    const d = addDays(today, 1)
    return { ok: true, date: d, weekday: WEEKDAY_NAMES_ID[weekdayOf(d)]! }
  }

  for (const [name, targetDay] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(text)) {
      const currentDay = weekdayOf(today)
      let delta = (targetDay - currentDay + 7) % 7
      if (delta === 0) delta = 7 // "senin" on a Monday means next Monday
      if (text.includes('depan') || text.includes('next')) {
        if (delta < 7) delta += 0 // already upcoming; keep within next 7 days
      }
      const d = addDays(today, delta)
      return { ok: true, date: d, weekday: WEEKDAY_NAMES_ID[targetDay]! }
    }
  }

  return { ok: false, error: 'unparseable_date' }
}
