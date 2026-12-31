// Publishing (SPEC 11): the copy of the data that a published timetable keeps, and what people without an admin account
// see of it. Pure.
import type { Card, Published, State } from './contract'
import { byId, openDays } from './data'
import { compile, open, roomsOf, type Placement } from './rules'

/** The data that a timetable needs to be shown for good: without the other terms, unavailable times, rules, drafts, and the link. */
export const freeze = (state: State): State => ({ ...state, terms: state.terms.filter(({ id }) => id === state.term), times: [], rules: [], drafts: [], link: null })

/** What the public link shows. Every field is named here, so nothing new in the data gets out by itself (SPEC 2). */
export function publicOf(state: State, placements: Placement[], publishedAt: string): Published {
  const timetable = open(compile(state), placements)
  const cards = timetable.model.blocks.flatMap(({ lesson, length }, b): Card[] => {
    const spot = timetable.spotOf(b), { subject, classes, teachers } = state.lessons[lesson]!
    return spot ? [{ day: spot.day, period: spot.period, length, start: spot.start, end: spot.end, subject, classes, teachers, rooms: roomsOf(timetable, b).map(({ id }) => id) }] : []
  }).sort((a, b) => a.day - b.day || a.start - b.start)
  const used = <T extends { id: number; name: string }>(list: T[], ids: (card: Card) => number[]) => { const all = new Set(cards.flatMap(ids)); return list.filter(({ id }) => all.has(id)) }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'id', { numeric: true })
  return {
    school: state.about.school, city: state.about.city, term: byId(state.terms, state.term)?.name ?? '', publishedAt, days: openDays(state), cards,
    breaks: state.bells.flatMap(({ id: bell, days }) => Object.entries(days).flatMap(([day, entries]) => entries.filter(({ kind }) => kind === 'other').map(({ start, end, label }) => ({ bell, day: Number(day), start, end, label })))),
    subjects: used(state.subjects, card => [card.subject]).map(({ id, name, color }) => ({ id, name, color })),
    classes: used(state.classes, card => card.classes).map(({ id, name, bell }) => ({ id, name, bell })),
    teachers: used(state.teachers, card => card.teachers).map(({ id, name }) => ({ id, name })).sort(byName),
    rooms: used(state.rooms, card => card.rooms).map(({ id, name }) => ({ id, name })).sort(byName),
  }
}

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'
/** 16 random characters, without those that look alike: an address that cannot be guessed. */
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => LETTERS[byte % LETTERS.length]).join('')
