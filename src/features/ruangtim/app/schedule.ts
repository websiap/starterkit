// Server data for Jadwal, Pertanyaan, and the calendar feed: query keys (the URL) and hooks. The live socket
// (live.ts) invalidates them by prefix ("events" and "checkins" of a room).
import { useQuery } from '@tanstack/react-query'
import type { CheckinDetail, CheckinSummary, EventDetail, EventOccurrence } from '../contract-schedule'
import { describeDays } from '../recurrence'
import { addDays, dayKey, dayStart } from './format'

export const roomEventsKey = (roomId: number, from: number, to: number) => `/api/ruangtim/rooms/${roomId}/events?from=${from}&to=${to}`
export const archivedEventsKey = (roomId: number) => `/api/ruangtim/rooms/${roomId}/events?archived=1`
export const myEventsKey = (from: number, to: number) => `/api/ruangtim/events?from=${from}&to=${to}`
export const eventKey = (id: number, at: number | null = null) => `/api/ruangtim/events/${id}${at ? `?at=${at}` : ''}`
export const eventPath = (id: number) => `/api/ruangtim/events/${id}`
export const checkinsKey = (roomId: number, archived = false) => `/api/ruangtim/rooms/${roomId}/checkins${archived ? '?archived=1' : ''}`
export const checkinKey = (id: number) => `/api/ruangtim/checkins/${id}`
export const CALENDAR_FEED = '/api/ruangtim/calendar-feed'

/** `roomId` null: Jadwal Saya. */
export const useEvents = (roomId: number | null, from: number, to: number) =>
  useQuery<EventOccurrence[]>({ queryKey: [roomId === null ? myEventsKey(from, to) : roomEventsKey(roomId, from, to)] })
export const useArchivedEvents = (roomId: number, enabled: boolean) =>
  useQuery<{ id: number; title: string; startsAt: number; archivedAt: number }[]>({ queryKey: [archivedEventsKey(roomId)], enabled })
export const useEvent = (id: number, at: number | null) => useQuery<EventDetail>({ queryKey: [eventKey(id, at)], enabled: id > 0 })
export const useCheckins = (roomId: number, archived = false) => useQuery<CheckinSummary[]>({ queryKey: [checkinsKey(roomId, archived)] })
export const useCheckin = (id: number) => useQuery<CheckinDetail>({ queryKey: [checkinKey(id)], enabled: id > 0 })
export const useCalendarFeed = () => useQuery<{ active: boolean; createdAt: number | null }>({ queryKey: [CALENDAR_FEED] })

/** The page of the event, at one occurrence of a repeating one. */
export const eventHref = (roomId: number, eventId: number, at: number | null = null) => `/app/ruang/${roomId}/jadwal/${eventId}${at ? `?at=${at}` : ''}`

/** The days (keys) of the month grid of `month` (`YYYY-MM`): whole weeks, Monday first. */
export function monthGrid(month: string): string[] {
  let key = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y!, m! - 1, 1)).getUTCDay()
  key = addDays(key, -((first + 6) % 7))
  const days: string[] = []
  while (days.length < 42) { days.push(key); key = addDays(key, 1) }
  // Five weeks are enough when the sixth starts in the next month.
  return days[35]!.slice(0, 7) !== month ? days.slice(0, 35) : days
}

export const monthOf = (at: number, timeZone: string) => dayKey(at, timeZone).slice(0, 7)

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number)
  const date = new Date(Date.UTC(y!, m! - 1 + by, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/** The range a list of day keys covers, as times in `timeZone`. */
export const rangeOfDays = (days: string[], timeZone: string) => ({ from: dayStart(days[0]!, timeZone), to: dayStart(addDays(days[days.length - 1]!, 1), timeZone) })

/** "10.00–11.00", "Sepanjang hari". */
export function timeRange(occurrence: { start: number; end: number; allDay: boolean }, timeZone: string) {
  if (occurrence.allDay) return 'Sepanjang hari'
  const format = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone })
  return occurrence.end > occurrence.start ? `${format.format(occurrence.start)}–${format.format(occurrence.end)}` : format.format(occurrence.start)
}

/** "Senin, 23 November 2026". */
export const longDay = (key: string, timeZone: string) =>
  new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(dayStart(key, timeZone))

/** When a check-in is asked: "Senin–Jumat 09.00", "Setiap hari 07.00". */
export const askedWhen = (checkin: Pick<CheckinSummary, 'days' | 'time'>) =>
  `${describeDays(checkin.days) === 'hari' ? 'Setiap hari' : describeDays(checkin.days)} ${checkin.time.replace(':', '.')}`
